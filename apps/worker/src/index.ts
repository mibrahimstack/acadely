import { closeMongo, ensureDatabase, getDb, pingMongo } from "@acadely/database";
import {
  bullConnection,
  defaultJobOptions,
  gmailJobId,
  gmailJobOptions,
  indexJobId,
  indexJobNames,
  indexJobOptions,
  maintenanceJobNames,
  notificationJobNames,
  notificationScanJobId,
  notificationScanJobOptions,
  pingRedis,
  queueNames,
  syncJobId,
  syncJobNames,
  syncJobOptions,
  type ClassroomSyncJob,
  type GmailScanJob,
  type IndexJob,
  type NotificationScanJob,
} from "@acadely/queue";
import { Queue, Worker } from "bullmq";
import { loadWorkerEnv } from "./config";
import { startHealthServer } from "./health";
import { createLogger } from "./logger";
import {
  createMaintenanceProcessor,
  HEARTBEAT_JOB,
  type HeartbeatState,
} from "./processors/maintenance";
import { listScanUserIds } from "./processors/scan-notifications";
import { scheduleSyncs } from "./processors/schedule-syncs";
import { throttle } from "./throttle";
import { startAgentWorker } from "./workers/agent-worker";
import { startAnalysisWorker } from "./workers/analysis-worker";
import { startIndexWorker } from "./workers/index-worker";
import { startNotificationWorker } from "./workers/notification-worker";
import { startSyncWorker } from "./workers/sync-worker";

const env = loadWorkerEnv();
const log = createLogger(env.LOG_LEVEL, env.NODE_ENV === "development");
const connection = bullConnection(env.REDIS_URL);
const heartbeat: HeartbeatState = { lastHeartbeatAt: null };

// Health first, so the server reports "redis: down" while Redis is unreachable
// instead of being silent.
const healthServer = startHealthServer(
  env.WORKER_HEALTH_PORT,
  {
    checkMongo: () => pingMongo(env.MONGODB_URI, env.MONGODB_DB),
    checkRedis: () => pingRedis(env.REDIS_URL),
    heartbeat,
    heartbeatIntervalMs: env.WORKER_HEARTBEAT_MS,
  },
  env.WORKER_HEALTH_HOST,
);

// ioredis retries connecting forever, which is what we want (it recovers when Redis
// returns), but it would log every attempt. Log the category at most every 30 s.
const CONNECTION_ERROR_LOG_INTERVAL_MS = 30_000;
const logConnectionError = throttle(
  CONNECTION_ERROR_LOG_INTERVAL_MS,
  (source: string, err: Error) =>
    log.warn(
      { source, code: (err as NodeJS.ErrnoException).code ?? err.name },
      "redis connection error (retrying)",
    ),
);

const maintenanceQueue = new Queue(queueNames.maintenance, { connection, defaultJobOptions });
maintenanceQueue.on("error", (err) => logConnectionError("queue", err));

// Producer for scheduled syncs (the web app enqueues sign-in / "Sync now" syncs itself).
const syncQueue = new Queue<ClassroomSyncJob | GmailScanJob>(queueNames.sync, { connection });
syncQueue.on("error", (err) => logConnectionError("sync-queue", err));

// After a sync stores new content, its passages are (re)indexed for the assistant.
const documentsQueue = new Queue<IndexJob>(queueNames.documents, { connection });
documentsQueue.on("error", (err) => logConnectionError("documents-queue", err));
const enqueueIndex = async (userId: string) => {
  await documentsQueue.add(
    indexJobNames.reconcile,
    { userId },
    {
      ...indexJobOptions,
      jobId: indexJobId(userId),
    },
  );
};

// Notification scans: on a schedule for everyone, and right after a student's sync.
const notificationsQueue = new Queue<NotificationScanJob>(queueNames.notifications, { connection });
notificationsQueue.on("error", (err) => logConnectionError("notifications-queue", err));
const enqueueScan = async (userId: string) => {
  await notificationsQueue.add(
    notificationJobNames.scan,
    { userId },
    { ...notificationScanJobOptions, jobId: notificationScanJobId(userId) },
  );
};

// Phase 9: after each Classroom sync, check school email (the job skips students who haven't
// turned Gmail on), so conflicts are compared against the freshest Classroom dates.
const enqueueGmail = async (userId: string) => {
  await syncQueue.add(
    syncJobNames.gmail,
    { userId },
    { ...gmailJobOptions, jobId: gmailJobId(userId) },
  );
};

const syncWorker = startSyncWorker(env, log, async (userId) => {
  await enqueueIndex(userId);
  await enqueueScan(userId);
  await enqueueGmail(userId);
});
syncWorker?.on("error", (err) => logConnectionError("sync-worker", err));

const analysisWorker = startAnalysisWorker(env, log);
analysisWorker.on("error", (err) => logConnectionError("analysis-worker", err));

const agentWorker = startAgentWorker(env, log);
agentWorker.on("error", (err) => logConnectionError("agent-worker", err));

const indexWorker = startIndexWorker(env, log);
indexWorker.on("error", (err) => logConnectionError("index-worker", err));

const notificationWorker = startNotificationWorker(env, log);
notificationWorker.on("error", (err) => logConnectionError("notification-worker", err));

const maintenanceWorker = new Worker(
  queueNames.maintenance,
  createMaintenanceProcessor(heartbeat, {
    scheduleNotificationScans: async () => {
      const ids = await listScanUserIds(await getDb(env.MONGODB_URI, env.MONGODB_DB));
      let failed = 0;
      for (const id of ids) await enqueueScan(id.toHexString()).catch(() => (failed += 1));
      return { students: ids.length, failed };
    },
    ...(syncWorker
      ? {
          scheduleSyncs: async () => {
            const result = await scheduleSyncs(
              await getDb(env.MONGODB_URI, env.MONGODB_DB),
              async (userId) => {
                const id = userId.toHexString();
                await syncQueue.add(
                  syncJobNames.classroom,
                  { userId: id, trigger: "schedule" },
                  { jobId: syncJobId(id), ...syncJobOptions },
                );
              },
            );
            log.info(result, "scheduled classroom syncs");
            return result;
          },
        }
      : {}),
  }),
  { connection, concurrency: 1 },
);
maintenanceWorker.on("failed", (job, err) =>
  log.error({ queue: queueNames.maintenance, jobName: job?.name, err: err.message }, "job failed"),
);
maintenanceWorker.on("error", (err) => logConnectionError("worker", err));

log.info(
  { healthPort: env.WORKER_HEALTH_PORT, syncWorker: syncWorker !== null },
  "worker starting",
);

// Apply collection validators and indexes (idempotent). Some guarantees depend on them, e.g.
// the unique index allowing one active analysis per assignment, so an older database is
// brought up to date here even if `npm run db:init` wasn't re-run after an upgrade.
try {
  const schema = await ensureDatabase(await getDb(env.MONGODB_URI, env.MONGODB_DB));
  log.info(schema, "database schema ensured");
} catch (err) {
  log.error({ err: (err as Error).message }, "couldn't apply the database schema");
}

// Idempotent: upserting the same scheduler id never creates duplicates across restarts.
// This resolves once Redis is reachable.
await maintenanceQueue.upsertJobScheduler(
  "maintenance-heartbeat",
  { every: env.WORKER_HEARTBEAT_MS },
  { name: HEARTBEAT_JOB, opts: { removeOnComplete: true, removeOnFail: 100 } },
);
log.info({ everyMs: env.WORKER_HEARTBEAT_MS }, "heartbeat scheduler registered");

await maintenanceQueue.upsertJobScheduler(
  "notification-scan-schedule",
  { every: env.NOTIFICATION_SCAN_MINUTES * 60_000 },
  {
    name: maintenanceJobNames.scheduleNotificationScans,
    opts: { removeOnComplete: true, removeOnFail: 100 },
  },
);
log.info({ everyMinutes: env.NOTIFICATION_SCAN_MINUTES }, "notification scans scheduled");

if (syncWorker) {
  await maintenanceQueue.upsertJobScheduler(
    "classroom-sync-schedule",
    { every: env.SYNC_INTERVAL_MINUTES * 60_000 },
    {
      name: maintenanceJobNames.scheduleSyncs,
      opts: { removeOnComplete: true, removeOnFail: 100 },
    },
  );
  log.info({ everyMinutes: env.SYNC_INTERVAL_MINUTES }, "background classroom sync scheduled");
} else {
  // Without Google config there is nothing to sync; don't leave a stale schedule behind.
  await maintenanceQueue.removeJobScheduler("classroom-sync-schedule");
}

async function shutdown(signal: string) {
  log.info({ signal }, "shutting down");
  healthServer.close();
  await maintenanceWorker.close();
  await syncWorker?.close();
  await analysisWorker.close();
  await agentWorker.close();
  await indexWorker.close();
  await notificationWorker.close();
  await syncQueue.close();
  await documentsQueue.close();
  await notificationsQueue.close();
  await maintenanceQueue.close();
  await closeMongo();
  process.exit(0);
}
process.on("SIGINT", () => void shutdown("SIGINT"));
process.on("SIGTERM", () => void shutdown("SIGTERM"));

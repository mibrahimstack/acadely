import { closeMongo, pingMongo } from "@acadely/database";
import { bullConnection, defaultJobOptions, pingRedis, queueNames } from "@acadely/queue";
import { Queue, Worker } from "bullmq";
import { loadWorkerEnv } from "./config";
import { startHealthServer } from "./health";
import { createLogger } from "./logger";
import {
  createMaintenanceProcessor,
  HEARTBEAT_JOB,
  type HeartbeatState,
} from "./processors/maintenance";
import { throttle } from "./throttle";
import { startSyncWorker } from "./workers/sync-worker";

const env = loadWorkerEnv();
const log = createLogger(env.LOG_LEVEL, env.NODE_ENV === "development");
const connection = bullConnection(env.REDIS_URL);
const heartbeat: HeartbeatState = { lastHeartbeatAt: null };

// Health first, so the server reports "redis: down" while Redis is unreachable
// instead of being silent.
const healthServer = startHealthServer(env.WORKER_HEALTH_PORT, {
  checkMongo: () => pingMongo(env.MONGODB_URI, env.MONGODB_DB),
  checkRedis: () => pingRedis(env.REDIS_URL),
  heartbeat,
  heartbeatIntervalMs: env.WORKER_HEARTBEAT_MS,
});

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

const maintenanceWorker = new Worker(
  queueNames.maintenance,
  createMaintenanceProcessor(heartbeat),
  { connection, concurrency: 1 },
);
maintenanceWorker.on("failed", (job, err) =>
  log.error({ queue: queueNames.maintenance, jobName: job?.name, err: err.message }, "job failed"),
);
maintenanceWorker.on("error", (err) => logConnectionError("worker", err));

const syncWorker = startSyncWorker(env, log);
syncWorker?.on("error", (err) => logConnectionError("sync-worker", err));

log.info(
  { healthPort: env.WORKER_HEALTH_PORT, syncWorker: syncWorker !== null },
  "worker starting",
);

// Idempotent: upserting the same scheduler id never creates duplicates across restarts.
// This resolves once Redis is reachable.
await maintenanceQueue.upsertJobScheduler(
  "maintenance-heartbeat",
  { every: env.WORKER_HEARTBEAT_MS },
  { name: HEARTBEAT_JOB, opts: { removeOnComplete: true, removeOnFail: 100 } },
);
log.info({ everyMs: env.WORKER_HEARTBEAT_MS }, "heartbeat scheduler registered");

async function shutdown(signal: string) {
  log.info({ signal }, "shutting down");
  healthServer.close();
  await maintenanceWorker.close();
  await syncWorker?.close();
  await maintenanceQueue.close();
  await closeMongo();
  process.exit(0);
}
process.on("SIGINT", () => void shutdown("SIGINT"));
process.on("SIGTERM", () => void shutdown("SIGTERM"));

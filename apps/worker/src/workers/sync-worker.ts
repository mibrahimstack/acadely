import { getDb } from "@acadely/database";
import { ClassroomClient, createOAuthClient, refreshAccessToken } from "@acadely/google";
import { bullConnection, queueNames, syncJobNames, type CourseSyncJob } from "@acadely/queue";
import { parseKeyring } from "@acadely/security";
import { UnrecoverableError, Worker, type Job } from "bullmq";
import type { WorkerEnv } from "../config";
import type { Logger } from "../logger";
import { runCourseSync } from "../processors/course-sync";

/**
 * Consumes the `sync` queue. Returns null (and logs why) when Google sign-in isn't
 * configured: jobs then wait in the queue instead of failing.
 */
export function startSyncWorker(env: WorkerEnv, log: Logger): Worker<CourseSyncJob> | null {
  if (!env.GOOGLE_CLIENT_ID || !env.GOOGLE_CLIENT_SECRET || !env.TOKEN_ENCRYPTION_KEYS) {
    log.warn(
      "sync worker not started: GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET and TOKEN_ENCRYPTION_KEYS are required",
    );
    return null;
  }
  const keyring = parseKeyring(env.TOKEN_ENCRYPTION_KEYS);
  const oauth = createOAuthClient({
    clientId: env.GOOGLE_CLIENT_ID,
    clientSecret: env.GOOGLE_CLIENT_SECRET,
    redirectUri: new URL("/api/auth/google/callback", env.APP_URL).toString(),
  });

  const processor = async (job: Job<CourseSyncJob>) => {
    if (job.name !== syncJobNames.courses)
      throw new UnrecoverableError(`Unknown sync job: ${job.name}`);
    const outcome = await runCourseSync(job.data, {
      db: await getDb(env.MONGODB_URI, env.MONGODB_DB),
      keyring,
      refreshAccessToken: (rt) => refreshAccessToken(oauth, rt),
      listCourses: (at) => new ClassroomClient({ accessToken: at }).listCourses(),
    });
    // Log ids and categories only, never tokens or course content.
    log.info(
      {
        jobId: job.id,
        userId: job.data.userId,
        outcome: outcome.status,
        category: "category" in outcome ? outcome.category : undefined,
      },
      "course sync finished",
    );
    // Temporary failures are retried by BullMQ (attempts/backoff set by the producer).
    if (outcome.status === "failed_retryable")
      throw new Error(`Retryable sync failure: ${outcome.category}`);
    return outcome;
  };

  const worker = new Worker<CourseSyncJob>(queueNames.sync, processor, {
    connection: bullConnection(env.REDIS_URL),
    concurrency: 4,
  });
  worker.on("failed", (job, err) =>
    log.warn(
      { jobId: job?.id, attemptsMade: job?.attemptsMade, err: err.message },
      "sync job attempt failed",
    ),
  );
  return worker;
}

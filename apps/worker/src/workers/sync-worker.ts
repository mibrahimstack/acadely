import { getDb } from "@acadely/database";
import { ClassroomClient, createOAuthClient, refreshAccessToken } from "@acadely/google";
import { bullConnection, queueNames, syncJobNames, type ClassroomSyncJob } from "@acadely/queue";
import { parseKeyring } from "@acadely/security";
import { UnrecoverableError, Worker, type Job } from "bullmq";
import type { WorkerEnv } from "../config";
import type { Logger } from "../logger";
import { runClassroomSync } from "../processors/classroom-sync";

const ACCEPTED_JOBS: string[] = [syncJobNames.classroom, syncJobNames.legacyCourses];

/**
 * Consumes the `sync` queue. Returns null (and logs why) when Google sign-in isn't
 * configured: jobs then wait in the queue instead of failing.
 */
export function startSyncWorker(
  env: WorkerEnv,
  log: Logger,
  onSynced: (userId: string) => Promise<void>,
): Worker<ClassroomSyncJob> | null {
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
  const classroom = (accessToken: string) => new ClassroomClient({ accessToken });

  const processor = async (job: Job<ClassroomSyncJob>) => {
    if (!ACCEPTED_JOBS.includes(job.name))
      throw new UnrecoverableError(`Unknown sync job: ${job.name}`);
    const startedAt = Date.now();
    const outcome = await runClassroomSync(job.data, {
      db: await getDb(env.MONGODB_URI, env.MONGODB_DB),
      keyring,
      refreshAccessToken: (rt) => refreshAccessToken(oauth, rt),
      listCourses: (at) => classroom(at).listCourses(),
      listCourseWork: (at, courseId) => classroom(at).listCourseWork(courseId),
      listMySubmissions: (at, courseId) => classroom(at).listMySubmissions(courseId),
      listCourseWorkMaterials: (at, courseId) => classroom(at).listCourseWorkMaterials(courseId),
      listAnnouncements: (at, courseId) => classroom(at).listAnnouncements(courseId),
    });
    // Log ids, counts and categories only, never tokens or course content.
    log.info(
      {
        jobId: job.id,
        userId: job.data.userId,
        trigger: job.data.trigger,
        outcome: outcome.status,
        ms: Date.now() - startedAt,
        ...("counts" in outcome
          ? { counts: outcome.counts, coursesFailed: outcome.courseErrors.length }
          : {}),
        ...("category" in outcome ? { category: outcome.category } : {}),
      },
      "classroom sync finished",
    );
    // Temporary failures are retried by BullMQ (attempts/backoff set by the producer).
    if (outcome.status === "failed_retryable")
      throw new Error(`Retryable sync failure: ${outcome.category}`);
    // Partial syncs too: whatever was stored is worth indexing and checking for reminders.
    // A failure to queue doesn't fail the sync; the next sync and the scan schedule catch up.
    if ("counts" in outcome)
      await onSynced(job.data.userId).catch((err: unknown) =>
        log.warn(
          { userId: job.data.userId, err: String(err) },
          "could not queue indexing or notification scan",
        ),
      );
    return outcome;
  };

  const worker = new Worker<ClassroomSyncJob>(queueNames.sync, processor, {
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

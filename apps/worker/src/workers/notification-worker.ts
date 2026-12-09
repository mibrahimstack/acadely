import { getDb } from "@acadely/database";
import {
  bullConnection,
  notificationJobNames,
  queueNames,
  type NotificationScanJob,
} from "@acadely/queue";
import { UnrecoverableError, Worker, type Job } from "bullmq";
import type { WorkerEnv } from "../config";
import type { Logger } from "../logger";
import { runNotificationScan } from "../processors/scan-notifications";

/** Consumes the `notifications` queue: one scan per job, for one student. */
export function startNotificationWorker(env: WorkerEnv, log: Logger): Worker<NotificationScanJob> {
  const processor = async (job: Job<NotificationScanJob>) => {
    if (job.name !== notificationJobNames.scan)
      throw new UnrecoverableError(`Unknown notifications job: ${job.name}`);
    const outcome = await runNotificationScan(
      await getDb(env.MONGODB_URI, env.MONGODB_DB),
      job.data,
    );
    const total = Object.values(outcome.created).reduce((a, b) => a + b, 0);
    // Counts only; never titles or messages.
    if (total > 0 || outcome.needsTimezone > 0)
      log.info({ jobId: job.id, userId: job.data.userId, ...outcome }, "notification scan");
    return outcome;
  };

  const worker = new Worker<NotificationScanJob>(queueNames.notifications, processor, {
    connection: bullConnection(env.REDIS_URL),
    concurrency: 2,
  });
  worker.on("failed", (job, err) =>
    log.warn(
      { jobId: job?.id, attemptsMade: job?.attemptsMade, err: err.message },
      "notification scan failed",
    ),
  );
  return worker;
}

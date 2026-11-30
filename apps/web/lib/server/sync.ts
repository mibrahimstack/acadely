import "server-only";
import { courseSyncJobId, syncJobNames, type SyncTrigger } from "@acadely/queue";
import type { ObjectId } from "mongodb";
import { syncQueue } from "./redis";

/**
 * Enqueues a course sync for the worker. Idempotent: repeated requests within the dedupe
 * window share one job id, which BullMQ ignores if it already exists.
 */
export async function enqueueCourseSync(userId: ObjectId, trigger: SyncTrigger): Promise<void> {
  const id = userId.toHexString();
  await syncQueue().add(
    syncJobNames.courses,
    { userId: id, trigger },
    {
      jobId: courseSyncJobId(id),
      attempts: 4,
      backoff: { type: "exponential", delay: 10_000 },
      removeOnComplete: { age: 24 * 60 * 60, count: 1000 },
      removeOnFail: false,
    },
  );
}

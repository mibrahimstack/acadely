import "server-only";
import {
  gmailJobId,
  gmailJobOptions,
  syncJobId,
  syncJobNames,
  syncJobOptions,
  type SyncTrigger,
} from "@acadely/queue";
import type { ObjectId } from "mongodb";
import { syncQueue } from "./redis";

/**
 * Enqueues a Classroom sync (courses + coursework) for the worker. Idempotent: repeated
 * requests within the dedupe window share one job id, which BullMQ ignores if it exists.
 */
export async function enqueueCourseSync(userId: ObjectId, trigger: SyncTrigger): Promise<void> {
  const id = userId.toHexString();
  await syncQueue().add(
    syncJobNames.classroom,
    { userId: id, trigger },
    { jobId: syncJobId(id), ...syncJobOptions },
  );
}

/** Phase 9: queue a Gmail deadline scan (deduplicated per student per minute). */
export async function enqueueGmailScan(userId: ObjectId): Promise<void> {
  const id = userId.toHexString();
  await syncQueue().add(
    syncJobNames.gmail,
    { userId: id },
    { jobId: gmailJobId(id), ...gmailJobOptions },
  );
}

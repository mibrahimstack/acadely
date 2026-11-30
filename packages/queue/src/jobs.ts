/** Job contracts shared by producers (web) and consumers (worker). */

export const syncJobNames = { courses: "sync-courses" } as const;

export type SyncTrigger = "signin" | "student" | "schedule";

export interface CourseSyncJob {
  userId: string; // ObjectId hex
  trigger: SyncTrigger;
}

/** Minimum gap between course syncs for one user. Requests inside the window are deduplicated. */
export const COURSE_SYNC_DEDUPE_MS = 60_000;

/**
 * Idempotency key: one course sync per user per window, however many times it's requested.
 * BullMQ ignores an add() whose jobId already exists. Custom ids must not contain ":".
 */
export function courseSyncJobId(userId: string, now = Date.now()): string {
  return `courses-${userId}-${Math.floor(now / COURSE_SYNC_DEDUPE_MS)}`;
}

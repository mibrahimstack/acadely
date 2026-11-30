/** Job contracts shared by producers (web, scheduler) and consumers (worker). */

export const syncJobNames = {
  /** Courses + coursework + the student's submissions (Phase 4). */
  classroom: "sync-classroom",
  /** Phase 3 name, still accepted by the worker so jobs queued before an upgrade run. */
  legacyCourses: "sync-courses",
} as const;

export const maintenanceJobNames = {
  heartbeat: "heartbeat",
  /** Periodically enqueues a Classroom sync for every active account. */
  scheduleSyncs: "schedule-syncs",
} as const;

export type SyncTrigger = "signin" | "student" | "schedule";

export interface ClassroomSyncJob {
  userId: string; // ObjectId hex
  trigger: SyncTrigger;
}

/** @deprecated Phase 3 name; same shape as ClassroomSyncJob. */
export type CourseSyncJob = ClassroomSyncJob;

/** Minimum gap between syncs for one user. Requests inside the window are deduplicated. */
export const SYNC_DEDUPE_MS = 60_000;

/**
 * Idempotency key: one Classroom sync per user per window, however often it's requested
 * (sign-in, "Sync now", scheduler). BullMQ ignores add() for an existing jobId.
 * Custom ids must not contain ":".
 */
export function syncJobId(userId: string, now = Date.now()): string {
  return `classroom-${userId}-${Math.floor(now / SYNC_DEDUPE_MS)}`;
}

/** Retry policy for Classroom sync jobs, shared by every producer. */
export const syncJobOptions = {
  attempts: 4,
  backoff: { type: "exponential", delay: 10_000 },
  removeOnComplete: { age: 24 * 60 * 60, count: 1000 },
  removeOnFail: false,
} as const;

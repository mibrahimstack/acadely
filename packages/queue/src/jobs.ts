/** Job contracts shared by producers (web, scheduler) and consumers (worker). */

export const syncJobNames = {
  /** Courses + coursework + the student's submissions (Phase 4). */
  classroom: "sync-classroom",
  /** Phase 3 name, still accepted by the worker so jobs queued before an upgrade run. */
  legacyCourses: "sync-courses",
  /** Phase 9: recent school email checked for deadlines (opt-in). */
  gmail: "sync-gmail",
} as const;

export const maintenanceJobNames = {
  heartbeat: "heartbeat",
  /** Periodically enqueues a Classroom sync for every active account. */
  scheduleSyncs: "schedule-syncs",
  /** Periodically enqueues a notification scan for every student (Phase 8). */
  scheduleNotificationScans: "schedule-notification-scans",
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

// ---------------------------------------------------------------- analysis (Phase 5)

export const analysisJobNames = {
  analyze: "analyze-assignment",
} as const;

/** The run document (assignmentAnalyses) is created by the producer before enqueueing. */
export interface AnalysisJob {
  userId: string; // ObjectId hex
  analysisId: string; // ObjectId hex
}

/** One job per run; enqueueing the same run twice is a no-op. */
export function analysisJobId(analysisId: string): string {
  return `analysis-${analysisId}`;
}

/**
 * Retries cover a local model runtime that is temporarily down (e.g. Ollama still starting).
 * Analyses are slow on a CPU, so the backoff is long and attempts are few.
 */
export const analysisJobOptions = {
  attempts: 3,
  backoff: { type: "exponential", delay: 30_000 },
  removeOnComplete: { age: 7 * 24 * 60 * 60, count: 1000 },
  removeOnFail: false,
} as const;

// ---------------------------------------------------------------- agent (Phase 6)

export const agentJobNames = {
  /** Start (or continue after a failure) a planning run. */
  plan: "plan-assignment",
  /** Continue a planning run after the student's decision. */
  resume: "resume-plan",
} as const;

/** The run (agentExecutions) is created by the producer before enqueueing. */
export interface PlanJob {
  userId: string; // ObjectId hex
  executionId: string; // ObjectId hex; also the LangGraph thread id
}

/** The approval was already decided and stored by the producer. */
export interface ResumePlanJob extends PlanJob {
  approvalId: string;
  decision: "approved" | "rejected";
}

export function planJobId(executionId: string): string {
  return `plan-${executionId}`;
}

/** One resume per decision: a double-submitted decision is queued once. */
export function resumePlanJobId(approvalId: string): string {
  return `plan-resume-${approvalId}`;
}

/**
 * Same budget as analyses (a CPU model is slow). A retried run continues from its LangGraph
 * checkpoint, so finished steps aren't repeated.
 */
export const agentJobOptions = {
  attempts: 3,
  backoff: { type: "exponential", delay: 30_000 },
  removeOnComplete: { age: 7 * 24 * 60 * 60, count: 1000 },
  removeOnFail: false,
} as const;

// ---------------------------------------------------------------- indexing (Phase 7)

export const indexJobNames = {
  /** Brings a user's searchable passages in line with their stored sources. */
  reconcile: "index-sources",
} as const;

export interface IndexJob {
  userId: string; // ObjectId hex
}

/** Requests within this window share one job; the job reads the latest state when it runs. */
export const INDEX_DEDUPE_MS = 10_000;

export function indexJobId(userId: string, now = Date.now()): string {
  return `index-${userId}-${Math.floor(now / INDEX_DEDUPE_MS)}`;
}

/** Retries cover Ollama or Qdrant being briefly down. Each run skips already-indexed sources. */
export const indexJobOptions = {
  attempts: 4,
  backoff: { type: "exponential", delay: 15_000 },
  removeOnComplete: { age: 24 * 60 * 60, count: 1000 },
  removeOnFail: false,
} as const;

// ---------------------------------------------------------------- notifications (Phase 8)

export const notificationJobNames = {
  /** Creates any due reminders, deadline-change alerts and the daily summary for one student. */
  scan: "scan-notifications",
} as const;

export interface NotificationScanJob {
  userId: string; // ObjectId hex
}

/** Scans requested within this window (scheduler, after a sync) share one job. */
export const NOTIFICATION_SCAN_DEDUPE_MS = 30_000;

export function notificationScanJobId(userId: string, now = Date.now()): string {
  return `notify-${userId}-${Math.floor(now / NOTIFICATION_SCAN_DEDUPE_MS)}`;
}

/**
 * A scan is idempotent (every notification has a unique key), so retries and overlapping
 * scans can't create duplicates.
 */
export const notificationScanJobOptions = {
  attempts: 3,
  backoff: { type: "exponential", delay: 10_000 },
  removeOnComplete: { age: 24 * 60 * 60, count: 1000 },
  removeOnFail: { age: 7 * 24 * 60 * 60 },
} as const;

// ---------------------------------------------------------------- Gmail (Phase 9)

export interface GmailScanJob {
  userId: string; // ObjectId hex
}

/** One Gmail scan per student per window, however often it's requested. */
export function gmailJobId(userId: string, now = Date.now()): string {
  return `gmail-${userId}-${Math.floor(now / SYNC_DEDUPE_MS)}`;
}

/** Retries cover Gmail or the local model being briefly unavailable. Scans skip done mail. */
export const gmailJobOptions = {
  attempts: 3,
  backoff: { type: "exponential", delay: 60_000 },
  removeOnComplete: { age: 7 * 24 * 60 * 60, count: 1000 },
  removeOnFail: false,
} as const;

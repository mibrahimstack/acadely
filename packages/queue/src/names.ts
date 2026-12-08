/**
 * Queue names from docs/architecture.md §2.2. Web enqueues, worker consumes.
 * Keeping them in one place stops producers and consumers drifting apart.
 */
export const queueNames = {
  sync: "sync",
  analysis: "analysis",
  agent: "agent",
  documents: "documents",
  notifications: "notifications",
  maintenance: "maintenance",
} as const;

export type QueueName = (typeof queueNames)[keyof typeof queueNames];

/** Default retry policy: exponential backoff; failed jobs are kept for inspection (dead letter). */
export const defaultJobOptions = {
  attempts: 5,
  backoff: { type: "exponential", delay: 5_000 },
  removeOnComplete: { age: 7 * 24 * 60 * 60, count: 1_000 },
  removeOnFail: false,
} as const;

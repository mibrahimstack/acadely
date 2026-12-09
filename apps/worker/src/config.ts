import { serverEnvSchema, EnvValidationError } from "@acadely/validation";
import { z } from "zod";

const workerEnvSchema = serverEnvSchema.extend({
  WORKER_HEALTH_PORT: z.coerce.number().int().min(1).max(65535).default(4100),
  /** Loopback by default; set 0.0.0.0 only where a platform probe needs it (docs/deployment.md). */
  WORKER_HEALTH_HOST: z.string().min(1).default("127.0.0.1"),
  /** How often the maintenance heartbeat job runs; proves the scheduler → queue → worker path works. */
  WORKER_HEARTBEAT_MS: z.coerce.number().int().min(5_000).default(60_000),
  /** Background Classroom sync interval per student. Minimum 5 minutes to respect Google quotas. */
  SYNC_INTERVAL_MINUTES: z.coerce.number().int().min(5).max(1440).default(30),
  /**
   * How often every student is scanned for due reminders, deadline changes and the daily
   * summary. A reminder can be up to this late (Phase 8).
   */
  NOTIFICATION_SCAN_MINUTES: z.coerce.number().int().min(1).max(60).default(5),
});

export type WorkerEnv = z.infer<typeof workerEnvSchema>;

export function loadWorkerEnv(source: Record<string, string | undefined> = process.env): WorkerEnv {
  const result = workerEnvSchema.safeParse(source);
  if (!result.success) {
    throw new EnvValidationError([...new Set(result.error.issues.map((i) => String(i.path[0])))]);
  }
  return result.data;
}

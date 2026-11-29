import type { Job } from "bullmq";

export const HEARTBEAT_JOB = "heartbeat";

export interface HeartbeatState {
  lastHeartbeatAt: number | null;
}

/**
 * Maintenance processor. Phase 1 has only the heartbeat, which records when the
 * scheduler → queue → worker path last completed. The health endpoint reports
 * a stale heartbeat as "down". Retention and cleanup jobs are added in later phases.
 */
export function createMaintenanceProcessor(state: HeartbeatState) {
  return async (job: Job): Promise<{ at: number }> => {
    if (job.name !== HEARTBEAT_JOB) {
      throw new Error(`Unknown maintenance job: ${job.name}`);
    }
    const at = Date.now();
    state.lastHeartbeatAt = at;
    return { at };
  };
}

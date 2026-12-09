import { maintenanceJobNames } from "@acadely/queue";
import type { Job } from "bullmq";

export const HEARTBEAT_JOB = maintenanceJobNames.heartbeat;

export interface HeartbeatState {
  lastHeartbeatAt: number | null;
}

export interface MaintenanceHandlers {
  /** Enqueues a Classroom sync for every active account (absent when Google isn't configured). */
  scheduleSyncs?: () => Promise<Record<string, number>>;
  /** Enqueues a notification scan for every student (Phase 8). */
  scheduleNotificationScans?: () => Promise<Record<string, number>>;
}

/**
 * Maintenance processor:
 * - heartbeat: records when the scheduler → queue → worker path last completed; the health
 *   endpoint reports a stale heartbeat as "down".
 * - schedule-syncs: periodic background sync of every connected student (Phase 4).
 * - schedule-notification-scans: periodic reminder and summary scan per student (Phase 8).
 */
export function createMaintenanceProcessor(
  state: HeartbeatState,
  handlers: MaintenanceHandlers = {},
) {
  return async (job: Job): Promise<Record<string, number>> => {
    if (job.name === HEARTBEAT_JOB) {
      const at = Date.now();
      state.lastHeartbeatAt = at;
      return { at };
    }
    if (job.name === maintenanceJobNames.scheduleSyncs && handlers.scheduleSyncs) {
      return handlers.scheduleSyncs();
    }
    if (
      job.name === maintenanceJobNames.scheduleNotificationScans &&
      handlers.scheduleNotificationScans
    ) {
      return handlers.scheduleNotificationScans();
    }
    throw new Error(`Unknown maintenance job: ${job.name}`);
  };
}

import type { ConnectedAccountDoc } from "@acadely/database";
import type { Db, ObjectId } from "mongodb";

/**
 * Finds every account that can be synced in the background (active, with a refresh token)
 * and enqueues a Classroom sync for each. Enqueueing is idempotent (job ids are
 * deduplicated per user per minute), so overlapping schedules never double-sync.
 */
export async function scheduleSyncs(
  db: Db,
  enqueue: (userId: ObjectId) => Promise<void>,
): Promise<{ accounts: number; enqueued: number; failed: number }> {
  const accounts = await db
    .collection<ConnectedAccountDoc>("connectedAccounts")
    .find(
      { provider: "google", connectionStatus: "active", encryptedRefreshToken: { $ne: null } },
      { projection: { userId: 1 } },
    )
    .toArray();
  let enqueued = 0;
  let failed = 0;
  for (const a of accounts) {
    try {
      await enqueue(a.userId);
      enqueued += 1;
    } catch {
      failed += 1;
    }
  }
  return { accounts: accounts.length, enqueued, failed };
}

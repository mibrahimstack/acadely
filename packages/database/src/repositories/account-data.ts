import type { Db, ObjectId } from "mongodb";
import { collectionSpecs } from "../collections";
import type { AuditLogDoc, CourseDoc, UserDoc } from "../types";
import { getGoogleAccount } from "./accounts";
import { deleteAgentThreads } from "./agent";

/** Fields never exported: secrets (hashed or encrypted) and bulky raw provider payloads. */
const EXPORT_EXCLUDED: Record<string, Record<string, 0>> = {
  sessions: { sessionHash: 0 },
  connectedAccounts: { encryptedAccessToken: 0, encryptedRefreshToken: 0 },
  courses: { raw: 0 },
  assignments: { raw: 0 },
  coursePosts: { raw: 0 },
  sourceVersions: { raw: 0 },
};

/**
 * Everything stored about a student, for export: every user-scoped collection in the
 * catalogue (so a new collection can't be left out), without token material, session
 * hashes or raw provider payloads.
 */
export async function exportUserData(db: Db, userId: ObjectId) {
  const [user, account] = await Promise.all([
    db.collection<UserDoc>("users").findOne({ _id: userId }),
    getGoogleAccount(db, userId),
  ]);
  const collections: Record<string, unknown[]> = {};
  for (const spec of collectionSpecs.filter((s) => s.userScoped)) {
    collections[spec.name] = await db
      .collection(spec.name)
      .find({ userId }, { projection: EXPORT_EXCLUDED[spec.name] ?? {} })
      .toArray();
  }
  return {
    exportedAt: new Date().toISOString(),
    user,
    googleConnection: account,
    courses: (collections.courses ?? []) as CourseDoc[],
    activity: ((collections.auditLogs ?? []) as AuditLogDoc[]).sort(
      (a, b) => b.timestamp.getTime() - a.timestamp.getTime(),
    ),
    collections,
  };
}

/**
 * Deletes every document owned by the student in every user-scoped collection, then the
 * user. Driven by the collection catalogue, so a new collection can't be forgotten.
 * Call only after revoking Google access.
 */
export async function deleteUserData(db: Db, userId: ObjectId): Promise<Record<string, number>> {
  const deleted: Record<string, number> = {};
  // LangGraph checkpoints are keyed by thread, not user: delete them while the student's
  // runs (which list their thread ids) still exist.
  deleted.agentCheckpoints = await deleteAgentThreads(db, userId);
  for (const spec of collectionSpecs.filter((s) => s.userScoped)) {
    deleted[spec.name] = (await db.collection(spec.name).deleteMany({ userId })).deletedCount;
  }
  deleted.users = (await db.collection("users").deleteOne({ _id: userId })).deletedCount;
  return deleted;
}

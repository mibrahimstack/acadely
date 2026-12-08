import type { Db, ObjectId } from "mongodb";
import { collectionSpecs } from "../collections";
import type { AuditLogDoc, CourseDoc, UserDoc } from "../types";
import { getGoogleAccount } from "./accounts";
import { deleteAgentThreads } from "./agent";

/**
 * Everything stored about a student, for export. Token material is excluded (the public
 * account projection), and so are internal raw provider payloads.
 */
export async function exportUserData(db: Db, userId: ObjectId) {
  const [user, account, courses, audit] = await Promise.all([
    db.collection<UserDoc>("users").findOne({ _id: userId }),
    getGoogleAccount(db, userId),
    db
      .collection<CourseDoc>("courses")
      .find({ userId }, { projection: { raw: 0 } })
      .toArray(),
    db
      .collection<AuditLogDoc>("auditLogs")
      .find({ userId })
      .sort({ timestamp: -1, _id: -1 })
      .toArray(),
  ]);
  return {
    exportedAt: new Date().toISOString(),
    user,
    googleConnection: account,
    courses,
    activity: audit,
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

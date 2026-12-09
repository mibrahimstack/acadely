import { contentHash } from "@acadely/security";
import { ObjectId, type AnyBulkWriteOperation, type Db } from "mongodb";
import type { CoursePostDoc } from "../types";

const posts = (db: Db) => db.collection<CoursePostDoc>("coursePosts");

/** A course post as produced by a source provider adapter (values copied, nothing inferred). */
export interface NormalizedCoursePost {
  kind: CoursePostDoc["kind"];
  providerPostId: string;
  title: string | null;
  text: string | null;
  materials: CoursePostDoc["materials"];
  sourceUrl: string | null;
  providerCreatedAt: string | null;
  providerUpdatedAt: string | null;
}

/** What identifies a change a student would notice (not Classroom's own timestamps). */
function hashOf(p: NormalizedCoursePost): string {
  return contentHash({ title: p.title, text: p.text, materials: p.materials });
}

/**
 * Upserts the COMPLETE listing of one kind of post for one course. Posts missing from a complete,
 * successful listing are marked unavailable (never deleted). Callers must not pass a partial
 * listing; the Classroom client throws instead of truncating.
 */
export async function syncCoursePosts(
  db: Db,
  args: {
    userId: ObjectId;
    connectedAccountId: ObjectId;
    courseId: ObjectId;
    kind: CoursePostDoc["kind"];
    listing: NormalizedCoursePost[];
  },
  now = new Date(),
): Promise<{ created: number; updated: number; unchanged: number; removed: number }> {
  const { userId, courseId, kind } = args;
  const existing = new Map(
    (await posts(db).find({ userId, courseId, kind }).toArray()).map((p) => [p.providerPostId, p]),
  );
  const ops: AnyBulkWriteOperation<CoursePostDoc>[] = [];
  let created = 0;
  let updated = 0;
  let unchanged = 0;
  for (const p of args.listing) {
    if (p.kind !== kind) continue;
    const hash = hashOf(p);
    const prev = existing.get(p.providerPostId);
    if (!prev) created++;
    else if (prev.contentHash !== hash || prev.sourceStatus !== "available") updated++;
    else unchanged++;
    ops.push({
      updateOne: {
        filter: { userId, courseId, kind, providerPostId: p.providerPostId },
        update: {
          $set: {
            ...p,
            connectedAccountId: args.connectedAccountId,
            contentHash: hash,
            sourceStatus: "available",
            lastSyncedAt: now,
            ...(prev && prev.contentHash === hash ? {} : { updatedAt: now }),
          },
          $setOnInsert: {
            _id: new ObjectId(),
            userId,
            courseId,
            provider: "google_classroom",
            createdAt: now,
          },
        },
        upsert: true,
      },
    });
  }
  const listed = new Set(args.listing.map((p) => p.providerPostId));
  const gone = [...existing.values()].filter(
    (p) => p.sourceStatus === "available" && !listed.has(p.providerPostId),
  );
  if (gone.length) {
    ops.push({
      updateMany: {
        filter: { _id: { $in: gone.map((p) => p._id) }, userId },
        update: { $set: { sourceStatus: "unavailable", updatedAt: now, lastSyncedAt: now } },
      },
    });
  }
  if (ops.length) await posts(db).bulkWrite(ops, { ordered: true });
  return { created, updated, unchanged, removed: gone.length };
}

export function listCoursePosts(
  db: Db,
  userId: ObjectId,
  filter: { courseId?: ObjectId; onlyAvailable?: boolean } = {},
): Promise<CoursePostDoc[]> {
  return posts(db)
    .find({
      userId,
      ...(filter.courseId ? { courseId: filter.courseId } : {}),
      ...(filter.onlyAvailable ? { sourceStatus: "available" as const } : {}),
    })
    .sort({ providerUpdatedAt: -1, _id: -1 })
    .toArray();
}

export function getCoursePost(db: Db, userId: ObjectId, postId: ObjectId) {
  return posts(db).findOne({ _id: postId, userId });
}

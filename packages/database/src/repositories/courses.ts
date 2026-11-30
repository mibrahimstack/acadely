import { ObjectId, type AnyBulkWriteOperation, type Db } from "mongodb";
import type { CourseDoc } from "../types";

const courses = (db: Db) => db.collection<CourseDoc>("courses");

/** Normalized course as produced by a source provider adapter. */
export interface NormalizedCourse {
  providerCourseId: string;
  name: string;
  section: string | null;
  description: string | null;
  room: string | null;
  courseState: string | null;
  sourceUrl: string | null;
  providerUpdatedAt: string | null;
  raw: Record<string, unknown>;
}

/**
 * Upserts the complete course listing for one account. Courses missing from a COMPLETE,
 * successful listing are marked "unavailable" (never deleted). Callers must not pass a
 * partial listing; the Classroom client throws instead of truncating.
 */
export async function syncCourseListing(
  db: Db,
  userId: ObjectId,
  connectedAccountId: ObjectId,
  listing: NormalizedCourse[],
  now = new Date(),
): Promise<{ created: number; updated: number; unavailable: number }> {
  const ops: AnyBulkWriteOperation<CourseDoc>[] = listing.map((c) => ({
    updateOne: {
      filter: { userId, provider: "google_classroom", providerCourseId: c.providerCourseId },
      update: {
        $set: { ...c, connectedAccountId, sourceStatus: "available", lastSyncedAt: now },
        $setOnInsert: { _id: new ObjectId(), createdAt: now },
      },
      upsert: true,
    },
  }));
  let created = 0;
  let updated = 0;
  if (ops.length) {
    const res = await courses(db).bulkWrite(ops, { ordered: false });
    created = res.upsertedCount;
    updated = res.matchedCount;
  }
  const ids = listing.map((c) => c.providerCourseId);
  const missing = await courses(db).updateMany(
    {
      userId,
      provider: "google_classroom",
      providerCourseId: { $nin: ids },
      sourceStatus: "available",
    },
    { $set: { sourceStatus: "unavailable", lastSyncedAt: now } },
  );
  return { created, updated, unavailable: missing.modifiedCount };
}

export function listCourses(db: Db, userId: ObjectId): Promise<CourseDoc[]> {
  return courses(db)
    .find({ userId }, { projection: { raw: 0 } })
    .sort({ sourceStatus: 1, name: 1 })
    .toArray();
}

export function getCourse(db: Db, userId: ObjectId, courseId: ObjectId): Promise<CourseDoc | null> {
  return courses(db).findOne({ _id: courseId, userId }, { projection: { raw: 0 } });
}

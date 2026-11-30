import { canonicalJson, contentHash } from "@acadely/security";
import { ObjectId, type Db } from "mongodb";
import type {
  AssignmentContent,
  AssignmentDoc,
  AssignmentStatusValue,
  FieldChange,
  SourceVersionDoc,
  StoredDue,
  StoredMaterial,
  SubmissionSnapshot,
} from "../types";

const assignments = (db: Db) => db.collection<AssignmentDoc>("assignments");
const versions = (db: Db) => db.collection<SourceVersionDoc>("sourceVersions");

/** One coursework item as produced by a provider adapter (see @acadely/google normalizeCourseWork). */
export interface IncomingAssignment {
  providerAssignmentId: string;
  title: string;
  description: string | null;
  due: StoredDue | null;
  sourceUrl: string | null;
  providerCreatedAt: string | null;
  providerUpdatedAt: string | null;
  workType: string | null;
  maxPoints: number | null;
  state: string | null;
  materials: StoredMaterial[];
  raw: Record<string, unknown>;
}

export interface IncomingSubmission {
  providerAssignmentId: string;
  /** Status Classroom is authoritative about, or null (not submitted). */
  status: "turned_in" | "returned" | null;
  snapshot: SubmissionSnapshot;
}

export type AssignmentEvent =
  | { type: "detected"; assignmentId: ObjectId }
  | { type: "updated"; assignmentId: ObjectId; version: number; fields: FieldChange["field"][] }
  | {
      type: "deadline_changed";
      assignmentId: ObjectId;
      version: number;
      before: StoredDue | null;
      after: StoredDue | null;
    }
  | { type: "removed"; assignmentId: ObjectId }
  | { type: "restored"; assignmentId: ObjectId };

export interface CourseAssignmentSyncResult {
  created: number;
  updated: number;
  unchanged: number;
  removed: number;
  restored: number;
  duplicatesInListing: number;
  events: AssignmentEvent[];
}

const CONTENT_FIELDS: (keyof AssignmentContent)[] = [
  "title",
  "description",
  "due",
  "materials",
  "maxPoints",
  "workType",
  "state",
];

function contentOf(a: IncomingAssignment): AssignmentContent {
  return {
    title: a.title,
    description: a.description,
    due: a.due,
    materials: a.materials,
    maxPoints: a.maxPoints,
    workType: a.workType,
    state: a.state,
  };
}

function contentOfDoc(d: AssignmentDoc): AssignmentContent {
  return {
    title: d.title,
    description: d.originalDescription,
    due: d.due,
    materials: d.materials,
    maxPoints: d.sourceMetadata.maxPoints,
    workType: d.sourceMetadata.workType,
    state: d.sourceMetadata.state,
  };
}

export function diffContent(before: AssignmentContent, after: AssignmentContent): FieldChange[] {
  return CONTENT_FIELDS.filter((f) => canonicalJson(before[f]) !== canonicalJson(after[f])).map(
    (field) => ({
      field,
      before: before[field],
      after: after[field],
    }),
  );
}

/** Classroom decides turned-in/returned; otherwise keep the student's own progress. */
function nextStatus(
  current: AssignmentStatusValue | null,
  fromClassroom: "turned_in" | "returned" | null,
): AssignmentStatusValue {
  if (fromClassroom) return fromClassroom;
  if (current === "in_progress" || current === "completed_by_student") return current;
  return "not_started"; // includes un-submitting (RECLAIMED_BY_STUDENT) after turned_in
}

const isDuplicateKey = (err: unknown) => (err as { code?: number }).code === 11000;

/**
 * Syncs the COMPLETE coursework listing of one course for one student.
 * - New item → assignment + source version 1 ("detected").
 * - Content hash changed → new immutable source version with a field diff ("updated";
 *   plus "deadline_changed" when the due date changed). Analysis is reset to "pending".
 * - Same hash → no new version; submission status and lastSyncedAt are refreshed.
 * - Missing from the listing → "unavailable" ("removed"), never deleted; reappearing → "restored".
 * Safe to run concurrently: unique indexes + optimistic version checks; a lost race is skipped.
 */
export async function syncCourseAssignments(
  db: Db,
  args: {
    userId: ObjectId;
    connectedAccountId: ObjectId;
    courseId: ObjectId;
    providerCourseId: string;
    listing: IncomingAssignment[];
    submissions: IncomingSubmission[];
  },
  now = new Date(),
): Promise<CourseAssignmentSyncResult> {
  const { userId, courseId, providerCourseId } = args;
  const result: CourseAssignmentSyncResult = {
    created: 0,
    updated: 0,
    unchanged: 0,
    removed: 0,
    restored: 0,
    duplicatesInListing: 0,
    events: [],
  };

  // Deduplicate the listing (the same id twice in one listing is counted, not stored twice).
  const byId = new Map<string, IncomingAssignment>();
  for (const item of args.listing) {
    if (byId.has(item.providerAssignmentId)) result.duplicatesInListing += 1;
    byId.set(item.providerAssignmentId, item);
  }
  const subs = new Map(args.submissions.map((s) => [s.providerAssignmentId, s]));
  const existing = new Map(
    (
      await assignments(db)
        .find({ userId, provider: "google_classroom", providerCourseId })
        .toArray()
    ).map((d) => [d.providerAssignmentId, d]),
  );

  for (const item of byId.values()) {
    const content = contentOf(item);
    const hash = contentHash(content);
    const sub = subs.get(item.providerAssignmentId) ?? null;
    const prev = existing.get(item.providerAssignmentId);
    const meta = {
      sourceUrl: item.sourceUrl,
      providerCreatedAt: item.providerCreatedAt,
      providerUpdatedAt: item.providerUpdatedAt,
      workType: item.workType,
      maxPoints: item.maxPoints,
      state: item.state,
    };

    if (!prev) {
      const assignmentId = new ObjectId();
      const versionId = new ObjectId();
      try {
        await assignments(db).insertOne({
          _id: assignmentId,
          userId,
          courseId,
          connectedAccountId: args.connectedAccountId,
          provider: "google_classroom",
          providerCourseId,
          providerAssignmentId: item.providerAssignmentId,
          title: item.title,
          originalDescription: item.description,
          due: item.due,
          materials: item.materials,
          sourceMetadata: meta,
          contentHash: hash,
          sourceVersion: 1,
          currentSourceVersionId: versionId,
          submission: sub?.snapshot ?? null,
          status: nextStatus(null, sub?.status ?? null),
          verificationStatus: "pending",
          sourceStatus: "available",
          firstSeenAt: now,
          lastSyncedAt: now,
          createdAt: now,
          updatedAt: now,
        });
      } catch (err) {
        if (isDuplicateKey(err)) continue; // a concurrent sync inserted it first
        throw err;
      }
      await versions(db).insertOne({
        _id: versionId,
        userId,
        entityType: "assignment",
        entityId: assignmentId,
        version: 1,
        contentHash: hash,
        content,
        raw: item.raw,
        retrievedAt: now,
        providerUpdatedAt: item.providerUpdatedAt,
        diff: null,
      });
      result.created += 1;
      result.events.push({ type: "detected", assignmentId });
      continue;
    }

    const status = nextStatus(prev.status, sub?.status ?? null);
    const wasUnavailable = prev.sourceStatus === "unavailable";

    if (prev.contentHash === hash) {
      await assignments(db).updateOne(
        { _id: prev._id, userId },
        {
          $set: {
            submission: sub?.snapshot ?? null,
            status,
            sourceStatus: "available",
            "sourceMetadata.sourceUrl": item.sourceUrl,
            "sourceMetadata.providerUpdatedAt": item.providerUpdatedAt,
            lastSyncedAt: now,
            ...(status !== prev.status || wasUnavailable ? { updatedAt: now } : {}),
          },
        },
      );
      result.unchanged += 1;
    } else {
      const version = prev.sourceVersion + 1;
      const diff = diffContent(contentOfDoc(prev), content);
      const versionId = new ObjectId();
      try {
        await versions(db).insertOne({
          _id: versionId,
          userId,
          entityType: "assignment",
          entityId: prev._id,
          version,
          contentHash: hash,
          content,
          raw: item.raw,
          retrievedAt: now,
          providerUpdatedAt: item.providerUpdatedAt,
          diff,
        });
      } catch (err) {
        if (isDuplicateKey(err)) continue; // a concurrent sync recorded this version
        throw err;
      }
      // Optimistic check: only advance from the version we diffed against.
      const res = await assignments(db).updateOne(
        { _id: prev._id, userId, sourceVersion: prev.sourceVersion },
        {
          $set: {
            title: item.title,
            originalDescription: item.description,
            due: item.due,
            materials: item.materials,
            sourceMetadata: meta,
            contentHash: hash,
            sourceVersion: version,
            currentSourceVersionId: versionId,
            submission: sub?.snapshot ?? null,
            status,
            // The source changed, so any earlier analysis no longer applies (Phase 5).
            verificationStatus: "pending",
            sourceStatus: "available",
            lastSyncedAt: now,
            updatedAt: now,
          },
        },
      );
      if (res.matchedCount === 0) continue;
      result.updated += 1;
      result.events.push({
        type: "updated",
        assignmentId: prev._id,
        version,
        fields: diff.map((d) => d.field),
      });
      if (diff.some((d) => d.field === "due")) {
        result.events.push({
          type: "deadline_changed",
          assignmentId: prev._id,
          version,
          before: prev.due,
          after: item.due,
        });
      }
    }
    if (wasUnavailable) {
      result.restored += 1;
      result.events.push({ type: "restored", assignmentId: prev._id });
    }
  }

  // Anything this student could see before but that's missing from the complete listing.
  for (const prev of existing.values()) {
    if (byId.has(prev.providerAssignmentId) || prev.sourceStatus === "unavailable") continue;
    await assignments(db).updateOne(
      { _id: prev._id, userId },
      { $set: { sourceStatus: "unavailable", lastSyncedAt: now, updatedAt: now } },
    );
    result.removed += 1;
    result.events.push({ type: "removed", assignmentId: prev._id });
  }
  return result;
}

/** Marks every assignment of courses that are no longer available as unavailable too. */
export async function markAssignmentsOfCoursesUnavailable(
  db: Db,
  userId: ObjectId,
  courseIds: ObjectId[],
  now = new Date(),
): Promise<number> {
  if (!courseIds.length) return 0;
  const res = await assignments(db).updateMany(
    { userId, courseId: { $in: courseIds }, sourceStatus: "available" },
    { $set: { sourceStatus: "unavailable", lastSyncedAt: now, updatedAt: now } },
  );
  return res.modifiedCount;
}

export function listAssignments(db: Db, userId: ObjectId): Promise<AssignmentDoc[]> {
  return assignments(db)
    .find({ userId })
    .sort({ "due.instant": 1, "due.date": 1, title: 1 })
    .toArray();
}

export function getAssignment(
  db: Db,
  userId: ObjectId,
  assignmentId: ObjectId,
): Promise<AssignmentDoc | null> {
  return assignments(db).findOne({ _id: assignmentId, userId });
}

/** Version history, newest first. The raw provider payload is omitted (it's large). */
export function listAssignmentVersions(
  db: Db,
  userId: ObjectId,
  assignmentId: ObjectId,
): Promise<Omit<SourceVersionDoc, "raw">[]> {
  return versions(db)
    .find({ userId, entityType: "assignment", entityId: assignmentId }, { projection: { raw: 0 } })
    .sort({ version: -1 })
    .toArray();
}

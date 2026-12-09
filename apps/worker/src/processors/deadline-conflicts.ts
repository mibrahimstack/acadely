import {
  createNotification,
  dueKeyOf,
  latestClaimsByAssignment,
  openConflict,
  supersedeConflicts,
  type AssignmentDoc,
  type StoredDue,
} from "@acadely/database";
import type { Db, ObjectId } from "mongodb";
import { describeDue, shortTitle } from "../notifications/rules";
import { calendarDateIn, formatCalendarDate } from "../notifications/zoned";

const OPEN_STATUSES = ["not_started", "in_progress"] as const;

export interface ReconcileOutcome {
  claims: number;
  agree: number;
  conflictsOpened: number;
  /** Exact Classroom deadlines can't be put on a calendar day without the student's zone. */
  needsTimezone: number;
}

/** The calendar day Classroom's deadline falls on for the student; undefined without a zone. */
function classroomDay(due: StoredDue | null, tz: string | null): string | null | undefined {
  if (!due) return null;
  if (!due.instant) return due.date;
  return tz ? calendarDateIn(new Date(due.instant), tz) : undefined;
}

/**
 * Compares the newest email claim for each open assignment with Classroom's current deadline
 * (as a calendar day in the student's zone) and keeps conflicts in step:
 * - they agree → any open conflict for the assignment is superseded;
 * - they differ → a conflict for (claim, Classroom date) exists, others are superseded, and a
 *   new one notifies the student once.
 * Derived from stored state, so it's safe to run after every scan and sync, and repeatedly.
 */
export async function reconcileDeadlineConflicts(
  db: Db,
  userId: ObjectId,
  tz: string | null,
  now = new Date(),
): Promise<ReconcileOutcome> {
  const out: ReconcileOutcome = { claims: 0, agree: 0, conflictsOpened: 0, needsTimezone: 0 };
  const claims = await latestClaimsByAssignment(db, userId);
  if (!claims.length) return out;
  const assignments = await db
    .collection<AssignmentDoc>("assignments")
    .find({ userId, _id: { $in: claims.map((c) => c.assignmentId) } })
    .toArray();
  const byId = new Map(assignments.map((a) => [a._id.toHexString(), a]));

  for (const claim of claims) {
    out.claims += 1;
    const a = byId.get(claim.assignmentId.toHexString());
    const open =
      a &&
      a.sourceStatus === "available" &&
      (OPEN_STATUSES as readonly string[]).includes(a.status);
    if (!a || !open) {
      // Turned in or removed: a disagreement no longer needs a decision.
      await supersedeConflicts(db, userId, claim.assignmentId, null, now);
      continue;
    }
    const day = classroomDay(a.due, tz);
    if (day === undefined) {
      out.needsTimezone += 1;
      continue;
    }
    if (day === claim.date) {
      out.agree += 1;
      await supersedeConflicts(db, userId, a._id, null, now);
      continue;
    }
    const { conflict, created } = await openConflict(
      db,
      {
        userId,
        assignmentId: a._id,
        claimId: claim._id,
        classroomDue: a.due,
        emailDate: claim.date,
      },
      now,
    );
    await supersedeConflicts(
      db,
      userId,
      a._id,
      { claimId: claim._id, classroomDueKey: dueKeyOf(a.due) },
      now,
    );
    if (created) {
      out.conflictsOpened += 1;
      const classroomSays = a.due ? describeDue(a.due, tz) : "no due date";
      await createNotification(
        db,
        {
          userId,
          type: "review_required",
          title: `Deadline conflict: ${shortTitle(a.title)}`,
          message: `Classroom: ${classroomSays}. An email says ${formatCalendarDate(claim.date)}. Choose which is right.`,
          relatedEntityId: a._id,
          idempotencyKey: `deadline_conflict:${conflict._id.toHexString()}`,
        },
        now,
      );
    }
  }
  return out;
}

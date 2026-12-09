import { ObjectId, type Db } from "mongodb";
import type {
  AssignmentDoc,
  DeadlineClaimDoc,
  DeadlineConflictDoc,
  EmailMessageDoc,
  GmailScanSummary,
  GmailSettings,
  StoredDue,
  UserDoc,
} from "../types";

/** Phase 9 storage: Gmail settings, processed messages, deadline claims and conflicts. */

export const GMAIL_LOOKBACK_DAYS = 30;
export const MAX_GMAIL_DOMAINS = 5;

const users = (db: Db) => db.collection<UserDoc>("users");
const messages = (db: Db) => db.collection<EmailMessageDoc>("emailMessages");
const claims = (db: Db) => db.collection<DeadlineClaimDoc>("deadlineClaims");
const conflicts = (db: Db) => db.collection<DeadlineConflictDoc>("conflicts");
const assignments = (db: Db) => db.collection<AssignmentDoc>("assignments");

const isDuplicateKey = (err: unknown) => (err as { code?: number }).code === 11000;

/** Stable text form of a Classroom due date ("none" when there is none). */
export function dueKeyOf(due: StoredDue | null): string {
  if (!due) return "none";
  return due.instant ?? `date-${due.date}`;
}

/**
 * The deadline the student works to: their choice from a resolved conflict while Classroom's
 * date is still the one they decided against, otherwise Classroom's.
 */
export function effectiveDue(a: Pick<AssignmentDoc, "due" | "studentDue">): StoredDue | null {
  if (a.studentDue && a.studentDue.classroomDueKey === dueKeyOf(a.due)) return a.studentDue.due;
  return a.due;
}

// ---------------------------------------------------------------- settings

export async function saveGmailSettings(
  db: Db,
  userId: ObjectId,
  s: { enabled: boolean; domains: string[] },
  now = new Date(),
): Promise<GmailSettings | null> {
  // A pipeline update keeps an existing lastScan and starts it at null the first time.
  const user = await users(db).findOneAndUpdate(
    { _id: userId },
    [
      {
        $set: {
          gmail: {
            enabled: s.enabled,
            domains: s.domains,
            lookbackDays: GMAIL_LOOKBACK_DAYS,
            updatedAt: now,
            lastScan: { $ifNull: ["$gmail.lastScan", null] },
          },
        },
      },
    ],
    { returnDocument: "after" },
  );
  return user?.gmail ?? null;
}

export async function recordGmailScan(
  db: Db,
  userId: ObjectId,
  summary: GmailScanSummary,
): Promise<void> {
  await users(db).updateOne(
    { _id: userId, gmail: { $exists: true } },
    { $set: { "gmail.lastScan": summary } },
  );
}

// ---------------------------------------------------------------- messages and claims

/** The subset of `ids` already processed for this student. */
export async function processedMessageIds(
  db: Db,
  userId: ObjectId,
  ids: string[],
): Promise<Set<string>> {
  const found = await messages(db)
    .find({ userId, providerMessageId: { $in: ids } }, { projection: { providerMessageId: 1 } })
    .toArray();
  return new Set(found.map((m) => m.providerMessageId));
}

export interface NewClaim {
  assignmentId: ObjectId;
  assignmentQuote: string;
  deadlineQuote: string;
  date: string;
}

/**
 * Records a processed message and its claims. Returns false (and stores nothing) if this
 * message was already recorded, so a replayed scan can't add claims twice.
 */
export async function recordEmailResult(
  db: Db,
  m: Omit<EmailMessageDoc, "_id" | "claimCount">,
  newClaims: NewClaim[],
  now = new Date(),
): Promise<boolean> {
  const _id = new ObjectId();
  try {
    await messages(db).insertOne({ _id, ...m, claimCount: newClaims.length });
  } catch (err) {
    if (isDuplicateKey(err)) return false;
    throw err;
  }
  for (const c of newClaims) {
    try {
      await claims(db).insertOne({
        _id: new ObjectId(),
        userId: m.userId,
        assignmentId: c.assignmentId,
        emailMessageId: _id,
        providerMessageId: m.providerMessageId,
        senderAddress: m.senderAddress,
        receivedAt: m.receivedAt,
        assignmentQuote: c.assignmentQuote,
        deadlineQuote: c.deadlineQuote,
        date: c.date,
        createdAt: now,
      });
    } catch (err) {
      // Two claims for the same assignment in one email: the first is kept.
      if (!isDuplicateKey(err)) throw err;
    }
  }
  return true;
}

/** The newest email claim per assignment: a later email supersedes an earlier one. */
export async function latestClaimsByAssignment(
  db: Db,
  userId: ObjectId,
): Promise<DeadlineClaimDoc[]> {
  const all = await claims(db).find({ userId }).sort({ receivedAt: -1, _id: -1 }).toArray();
  const seen = new Set<string>();
  return all.filter((c) => {
    const k = c.assignmentId.toHexString();
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

export function getClaim(db: Db, userId: ObjectId, id: ObjectId) {
  return claims(db).findOne({ _id: id, userId });
}

// ---------------------------------------------------------------- conflicts

/**
 * Opens a conflict for (claim, Classroom due date) unless one exists. Returns it and whether
 * it was created now. Safe under concurrent scans (unique index).
 */
export async function openConflict(
  db: Db,
  c: {
    userId: ObjectId;
    assignmentId: ObjectId;
    claimId: ObjectId;
    classroomDue: StoredDue | null;
    emailDate: string;
  },
  now = new Date(),
): Promise<{ conflict: DeadlineConflictDoc; created: boolean }> {
  const classroomDueKey = dueKeyOf(c.classroomDue);
  const filter = { userId: c.userId, claimId: c.claimId, classroomDueKey };
  const doc: DeadlineConflictDoc = {
    _id: new ObjectId(),
    userId: c.userId,
    assignmentId: c.assignmentId,
    field: "due",
    claimId: c.claimId,
    classroomDue: c.classroomDue,
    classroomDueKey,
    emailDate: c.emailDate,
    status: "open",
    resolution: null,
    createdAt: now,
    updatedAt: now,
  };
  try {
    await conflicts(db).insertOne(doc);
    return { conflict: doc, created: true };
  } catch (err) {
    if (!isDuplicateKey(err)) throw err;
    const existing = await conflicts(db).findOne(filter);
    if (!existing) throw err;
    return { conflict: existing, created: false };
  }
}

/**
 * Open conflicts of an assignment that no longer describe the current disagreement (a newer
 * email, Classroom changed, or the two now agree) are marked superseded, never deleted.
 */
export async function supersedeConflicts(
  db: Db,
  userId: ObjectId,
  assignmentId: ObjectId,
  keep: { claimId: ObjectId; classroomDueKey: string } | null,
  now = new Date(),
): Promise<number> {
  const res = await conflicts(db).updateMany(
    {
      userId,
      assignmentId,
      status: "open",
      claimId: { $exists: true },
      ...(keep
        ? {
            $nor: [{ claimId: keep.claimId, classroomDueKey: keep.classroomDueKey }],
          }
        : {}),
    },
    { $set: { status: "superseded", updatedAt: now } },
  );
  return res.modifiedCount;
}

export function listAssignmentConflicts(
  db: Db,
  userId: ObjectId,
  assignmentId: ObjectId,
): Promise<DeadlineConflictDoc[]> {
  return conflicts(db)
    .find({ userId, assignmentId, claimId: { $exists: true } })
    .sort({ createdAt: -1 })
    .toArray();
}

export function countOpenConflicts(db: Db, userId: ObjectId): Promise<number> {
  return conflicts(db).countDocuments({ userId, status: "open", claimId: { $exists: true } });
}

export async function openConflictAssignmentIds(db: Db, userId: ObjectId): Promise<ObjectId[]> {
  const ids = await conflicts(db).distinct("assignmentId", {
    userId,
    status: "open",
    claimId: { $exists: true },
  });
  return ids as ObjectId[];
}

export type ResolveResult =
  | { ok: true; conflict: DeadlineConflictDoc }
  | { ok: false; reason: "not_found" | "not_open" | "stale" };

/**
 * The student's decision. "email" makes the email's date the working deadline for as long
 * as Classroom keeps the date it was compared with; "classroom" keeps Classroom's.
 * Classroom's own record is never modified.
 */
export async function resolveConflict(
  db: Db,
  userId: ObjectId,
  conflictId: ObjectId,
  choice: "classroom" | "email",
  now = new Date(),
): Promise<ResolveResult> {
  const conflict = await conflicts(db).findOne({
    _id: conflictId,
    userId,
    claimId: { $exists: true },
  });
  if (!conflict) return { ok: false, reason: "not_found" };
  if (conflict.status !== "open") return { ok: false, reason: "not_open" };
  const assignment = await assignments(db).findOne(
    { _id: conflict.assignmentId, userId },
    { projection: { due: 1 } },
  );
  if (!assignment) return { ok: false, reason: "not_found" };
  // Classroom changed since the conflict was found: the student would be deciding about
  // dates that are no longer the ones shown.
  if (dueKeyOf(assignment.due) !== conflict.classroomDueKey) return { ok: false, reason: "stale" };

  const resolution = { choice, resolvedBy: "student" as const, resolvedAt: now };
  const res = await conflicts(db).findOneAndUpdate(
    { _id: conflictId, userId, status: "open" },
    { $set: { status: "resolved", resolution, updatedAt: now } },
    { returnDocument: "after" },
  );
  if (!res) return { ok: false, reason: "not_open" };

  if (choice === "email") {
    const due: StoredDue = {
      date: conflict.emailDate,
      time: null,
      timezone: "UTC",
      instant: null,
      origin: "student_provided",
    };
    await assignments(db).updateOne(
      { _id: conflict.assignmentId, userId },
      {
        $set: {
          studentDue: { due, conflictId, classroomDueKey: conflict.classroomDueKey },
          updatedAt: now,
        },
      },
    );
  } else {
    await assignments(db).updateOne(
      { _id: conflict.assignmentId, userId },
      { $set: { studentDue: null, updatedAt: now } },
    );
  }
  return { ok: true, conflict: res };
}

/**
 * Turning Gmail off: deletes every stored email record, claim and email conflict, and any
 * deadline chosen from an email. Classroom data is untouched.
 */
export async function deleteGmailData(
  db: Db,
  userId: ObjectId,
  now = new Date(),
): Promise<Record<string, number>> {
  const deleted = {
    emailMessages: (await messages(db).deleteMany({ userId })).deletedCount,
    deadlineClaims: (await claims(db).deleteMany({ userId })).deletedCount,
    conflicts: (await conflicts(db).deleteMany({ userId, claimId: { $exists: true } }))
      .deletedCount,
    chosenDeadlines: (
      await assignments(db).updateMany(
        { userId, studentDue: { $ne: null, $exists: true } },
        { $set: { studentDue: null, updatedAt: now } },
      )
    ).modifiedCount,
  };
  await users(db).updateOne(
    { _id: userId, gmail: { $exists: true } },
    { $set: { "gmail.enabled": false, "gmail.lastScan": null, "gmail.updatedAt": now } },
  );
  return deleted;
}

export function listClaimsByIds(
  db: Db,
  userId: ObjectId,
  ids: ObjectId[],
): Promise<DeadlineClaimDoc[]> {
  if (!ids.length) return Promise.resolve([]);
  return claims(db)
    .find({ userId, _id: { $in: ids } })
    .toArray();
}

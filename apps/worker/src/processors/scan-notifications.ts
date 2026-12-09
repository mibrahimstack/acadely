import {
  createNotification,
  effectiveDue,
  getUser,
  type AssignmentDoc,
  type SourceVersionDoc,
  type StoredDue,
  type SyncRunDoc,
} from "@acadely/database";
import type { NotificationScanJob } from "@acadely/queue";
import { ObjectId, type Db } from "mongodb";
import {
  ANNOUNCE_WINDOW_DAYS,
  changeMessage,
  deadlinePassed,
  detectedMessage,
  dueKey,
  reminderMessage,
  reminderState,
  shortTitle,
  summaryCounts,
  summaryDate,
  summaryMessage,
  withinAnnounceWindow,
} from "../notifications/rules";
import { isValidTimeZone, localHour } from "../notifications/zoned";

export interface NotificationScanOutcome {
  status: "scanned" | "skipped";
  reason?: "no_user";
  /** Notifications created by this scan (0 when everything already existed). */
  created: { reminders: number; changes: number; detected: number; summary: number };
  /** Date-only deadlines and the daily summary need the student's zone; counted when unknown. */
  needsTimezone: number;
}

const OPEN_STATUSES = ["not_started", "in_progress"] as const;

/**
 * Creates every notification that should exist for one student at `now` and doesn't yet:
 * - deadline reminders (lead time from Settings) for open work whose deadline hasn't passed;
 * - deadline changes recorded by sync in the last ANNOUNCE_WINDOW_DAYS days;
 * - assignments detected after the first full sync and created recently in Classroom;
 * - the daily summary, once per local day from SUMMARY_HOUR, if anything is due.
 *
 * It reads stored state, not sync events, so a retried, replayed or concurrent scan finds
 * the same answer; the unique idempotency key turns every repeat into a no-op.
 */
export async function runNotificationScan(
  db: Db,
  job: NotificationScanJob,
  now = new Date(),
): Promise<NotificationScanOutcome> {
  const created = { reminders: 0, changes: 0, detected: 0, summary: 0 };
  const userId = new ObjectId(job.userId);
  const user = await getUser(db, userId);
  if (!user) return { status: "skipped", reason: "no_user", created, needsTimezone: 0 };

  const zone = user.timezone ?? user.detectedTimezone ?? null;
  const tz = zone && isValidTimeZone(zone) ? zone : null;
  const prefs = user.preferences.notifications;
  let needsTimezone = 0;

  const open = await db
    .collection<AssignmentDoc>("assignments")
    .find({ userId, sourceStatus: "available", status: { $in: [...OPEN_STATUSES] } })
    .toArray();
  const openById = new Map(open.map((a) => [a._id.toHexString(), a]));

  const add = (
    type: Parameters<typeof createNotification>[1]["type"],
    title: string,
    message: string,
    relatedEntityId: ObjectId | null,
    idempotencyKey: string,
  ) =>
    createNotification(db, { userId, type, title, message, relatedEntityId, idempotencyKey }, now);

  // Reminders.
  for (const a of open) {
    // The deadline the student works to (a resolved email conflict can change it).
    const due = effectiveDue(a);
    if (!due) continue;
    const state = reminderState(due, prefs.reminderLeadHours, now, tz);
    if (state === "needs_timezone") needsTimezone += 1;
    if (state !== "due") continue;
    const key = `deadline_reminder:${a._id.toHexString()}:${dueKey(due)}:${prefs.reminderLeadHours}h`;
    if (
      await add(
        "deadline_reminder",
        `Reminder: ${shortTitle(a.title)}`,
        reminderMessage(due, tz),
        a._id,
        key,
      )
    )
      created.reminders += 1;
  }

  // Deadline changes (each recorded source version whose diff includes the due date).
  const since = new Date(now.getTime() - ANNOUNCE_WINDOW_DAYS * 86_400_000);
  const changed = await db
    .collection<SourceVersionDoc>("sourceVersions")
    .find(
      { userId, entityType: "assignment", "diff.field": "due", retrievedAt: { $gte: since } },
      { projection: { raw: 0, content: 0 } },
    )
    .toArray();
  for (const v of changed) {
    const a = openById.get(v.entityId.toHexString());
    if (!a) continue; // submitted, removed, or gone: a changed deadline no longer matters
    const d = v.diff?.find((x) => x.field === "due");
    if (!d) continue;
    const key = `deadline_changed:${a._id.toHexString()}:v${v.version}`;
    if (
      await add(
        "deadline_changed",
        `Deadline changed: ${shortTitle(a.title)}`,
        changeMessage(d.before as StoredDue | null, d.after as StoredDue | null, tz),
        a._id,
        key,
      )
    )
      created.changes += 1;
  }

  // New assignments. The first full sync imports everything at once, so only items first
  // seen after it count, and only if Classroom says they were created recently (an item
  // from a course whose first read failed is old, not new).
  const firstSync = await db
    .collection<SyncRunDoc>("syncRuns")
    .find({ userId, scope: "classroom", status: { $in: ["succeeded", "partial"] } })
    .sort({ startedAt: 1 })
    .limit(1)
    .next();
  const importedUntil = firstSync?.finishedAt ?? null;
  if (importedUntil) {
    for (const a of open) {
      if (a.firstSeenAt <= importedUntil || !withinAnnounceWindow(a.firstSeenAt, now)) continue;
      const createdAt = a.sourceMetadata.providerCreatedAt;
      if (createdAt && !withinAnnounceWindow(new Date(createdAt), now)) continue;
      if (a.due && deadlinePassed(a.due, now, tz) === true) continue;
      const key = `assignment_detected:${a._id.toHexString()}`;
      if (
        await add(
          "assignment_detected",
          `New assignment: ${shortTitle(a.title)}`,
          detectedMessage(a.due, tz),
          a._id,
          key,
        )
      )
        created.detected += 1;
    }
  }

  // Daily summary.
  if (prefs.dailySummary) {
    if (!tz) needsTimezone += 1;
    else {
      const day = summaryDate(now, tz, localHour(now, tz));
      const message = day
        ? summaryMessage(
            summaryCounts(
              open.flatMap((a) => {
                const due = effectiveDue(a);
                return due ? [due] : [];
              }),
              now,
              tz,
            ),
          )
        : null;
      if (
        day &&
        message &&
        (await add("daily_summary", "Today's deadlines", message, null, `daily_summary:${day}`))
      )
        created.summary += 1;
    }
  }

  return { status: "scanned", created, needsTimezone };
}

/** Every student; the scan itself decides whether anything is due. */
export async function listScanUserIds(db: Db): Promise<ObjectId[]> {
  const users = await db
    .collection("users")
    .find({}, { projection: { _id: 1 } })
    .toArray();
  return users.map((u) => u._id as ObjectId);
}

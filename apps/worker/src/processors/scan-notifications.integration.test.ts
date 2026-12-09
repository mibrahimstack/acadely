import {
  closeMongo,
  ensureDatabase,
  findOrCreateUserForGoogle,
  finishSyncRun,
  getDb,
  listNotifications,
  setDetectedTimezone,
  startSyncRun,
  syncCourseAssignments,
  updateUserSettings,
  defaultPreferences,
  type IncomingAssignment,
  type IncomingSubmission,
  type NotificationDoc,
  type StoredDue,
} from "@acadely/database";
import { ObjectId, type Db } from "mongodb";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { runNotificationScan } from "./scan-notifications";

/** Real MongoDB (MONGODB_INTEGRATION=1). Time is simulated: every call passes `now`. */
const enabled = process.env.MONGODB_INTEGRATION === "1";

const exact = (instant: string): StoredDue => ({
  date: instant.slice(0, 10),
  time: instant.slice(11, 19),
  timezone: "UTC",
  instant,
  origin: "classroom_structured",
});
const dateOnly = (date: string): StoredDue => ({
  date,
  time: null,
  timezone: "UTC",
  instant: null,
  origin: "classroom_structured",
});
const at = (s: string) => new Date(s);
const MIN = 60_000;

function item(id: string, due: StoredDue | null, createdAt: string): IncomingAssignment {
  return {
    providerAssignmentId: id,
    title: `Assignment ${id}`,
    description: null,
    due,
    sourceUrl: null,
    providerCreatedAt: createdAt,
    providerUpdatedAt: createdAt,
    workType: "ASSIGNMENT",
    maxPoints: null,
    state: "PUBLISHED",
    materials: [],
    raw: { id, due },
  };
}

describe.skipIf(!enabled)("notification scan (real MongoDB, simulated time)", () => {
  let db: Db;
  let seq = 0;
  beforeAll(async () => {
    db = await getDb(
      process.env.MONGODB_URI ?? "mongodb://localhost:27017",
      `acadely_notify_test_${Date.now()}`,
    );
    await ensureDatabase(db);
  });
  afterAll(async () => {
    await db.dropDatabase();
    await closeMongo();
  });

  /** A student with one course, imported by a first full sync at `importAt`. */
  async function student(opts: {
    timezone?: string | null;
    detected?: string;
    leadHours?: number;
    dailySummary?: boolean;
    listing: IncomingAssignment[];
    importAt: Date;
  }) {
    seq += 1;
    const { user } = await findOrCreateUserForGoogle(db, {
      sub: `n-${seq}`,
      email: `n${seq}@uni.edu`,
      name: null,
      picture: null,
    });
    await updateUserSettings(db, user._id, {
      ...(opts.timezone ? { timezone: opts.timezone } : {}),
      preferences: {
        ...defaultPreferences,
        notifications: {
          ...defaultPreferences.notifications,
          reminderLeadHours: opts.leadHours ?? 24,
          dailySummary: opts.dailySummary ?? false,
        },
      },
    });
    if (opts.detected) await setDetectedTimezone(db, user._id, opts.detected);
    const ctx = {
      userId: user._id,
      connectedAccountId: new ObjectId(),
      courseId: new ObjectId(),
      providerCourseId: `c-${seq}`,
    };
    const sync = async (
      listing: IncomingAssignment[],
      now: Date,
      submissions: IncomingSubmission[] = [],
    ) => {
      const runId = await startSyncRun(
        db,
        {
          userId: ctx.userId,
          connectedAccountId: ctx.connectedAccountId,
          scope: "classroom",
          trigger: "schedule",
        },
        now,
      );
      await syncCourseAssignments(db, { ...ctx, listing, submissions }, now);
      await finishSyncRun(db, ctx.userId, runId, { status: "succeeded", counts: {} }, now);
    };
    await sync(opts.listing, opts.importAt);
    const scan = (now: Date) => runNotificationScan(db, { userId: ctx.userId.toHexString() }, now);
    const all = async () =>
      (await listNotifications(db, ctx.userId)).sort(
        (a, b) =>
          a.createdAt.getTime() - b.createdAt.getTime() ||
          a.idempotencyKey.localeCompare(b.idempotencyKey),
      );
    return { userId: ctx.userId, sync, scan, all };
  }

  const summary = (ns: NotificationDoc[]) =>
    ns.map((n) => `${n.createdAt.toISOString()} ${n.type} ${n.title}`);

  it("replays a simulated week: every notification exactly once, at the right time", async () => {
    // Student in Asia/Karachi (UTC+5, no DST), 24-hour reminders, daily summary on.
    const t0 = at("2027-05-01T00:00:00Z");
    const A = item("A", exact("2027-05-05T12:00:00Z"), "2027-04-20T00:00:00Z");
    const B = item("B", dateOnly("2027-05-06"), "2027-04-20T00:00:00Z");
    const C = item("C", null, "2027-04-20T00:00:00Z");
    const s = await student({
      timezone: "Asia/Karachi",
      dailySummary: true,
      listing: [A, B, C],
      importAt: t0,
    });

    // At 3 May 00:00Z the teacher moves A one day earlier and posts D.
    const change = at("2027-05-03T00:00:00Z");
    const A2 = item("A", exact("2027-05-04T12:00:00Z"), "2027-04-20T00:00:00Z");
    const D = item("D", exact("2027-05-07T10:00:00Z"), "2027-05-02T23:00:00Z");

    const end = at("2027-05-08T00:00:00Z");
    for (let t = t0.getTime(); t < end.getTime(); t += 15 * MIN) {
      const now = new Date(t);
      if (t === change.getTime()) {
        await s.sync([A2, B, C, D], now);
        // A replayed sync of the same listing (retry, duplicate job) changes nothing.
        await s.sync([A2, B, C, D], now);
      }
      // Every step is scanned twice in parallel and once more after: replays and races.
      await Promise.all([s.scan(now), s.scan(now)]);
      await s.scan(now);
    }

    expect(summary(await s.all())).toEqual([
      "2027-05-01T02:00:00.000Z daily_summary Today's deadlines",
      "2027-05-02T02:00:00.000Z daily_summary Today's deadlines",
      "2027-05-03T00:00:00.000Z assignment_detected New assignment: Assignment D",
      "2027-05-03T00:00:00.000Z deadline_changed Deadline changed: Assignment A",
      "2027-05-03T02:00:00.000Z daily_summary Today's deadlines",
      // A's new deadline: 4 May 12:00Z, so 24 h before. The old deadline's reminder
      // (4 May 12:00Z for 5 May) never fires because the deadline moved first.
      "2027-05-03T12:00:00.000Z deadline_reminder Reminder: Assignment A",
      "2027-05-04T02:00:00.000Z daily_summary Today's deadlines",
      // B is date-only (6 May). In Karachi that day starts 5 May 19:00Z; 24 h before.
      "2027-05-04T19:00:00.000Z deadline_reminder Reminder: Assignment B",
      "2027-05-05T02:00:00.000Z daily_summary Today's deadlines",
      "2027-05-06T02:00:00.000Z daily_summary Today's deadlines",
      "2027-05-06T10:00:00.000Z deadline_reminder Reminder: Assignment D",
      "2027-05-07T02:00:00.000Z daily_summary Today's deadlines",
    ]);
    const ns = await s.all();
    expect(new Set(ns.map((n) => n.idempotencyKey)).size).toBe(ns.length);
    const byTitle = (t: string) => ns.find((n) => n.title === t);
    expect(byTitle("Deadline changed: Assignment A")?.message).toBe(
      "Was Wed, May 5, 5:00 PM (Asia/Karachi). Now Tue, May 4, 5:00 PM (Asia/Karachi).",
    );
    expect(byTitle("Reminder: Assignment B")?.message).toBe(
      "Due Thu, May 6 (date only, no time given).",
    );
    // Karachi 07:00 on 1 May: A (5 May) and B (6 May) are within the next 7 days.
    expect(ns[0]?.message).toBe("2 more in the next 7 days.");
    expect(ns.at(-1)?.message).toBe("1 due today · 2 deadlines missed in the last 7 days.");
  }, 180_000); // 672 steps × 3 scans

  it("a deadline moved later after its reminder gets a change alert and a new reminder", async () => {
    const s = await student({
      timezone: "UTC",
      listing: [item("X", exact("2027-06-05T12:00:00Z"), "2027-05-01T00:00:00Z")],
      importAt: at("2027-06-01T00:00:00Z"),
    });
    await s.scan(at("2027-06-04T12:00:00Z")); // first reminder
    await s.sync(
      [item("X", exact("2027-06-08T12:00:00Z"), "2027-05-01T00:00:00Z")],
      at("2027-06-04T18:00:00Z"),
    );
    await s.scan(at("2027-06-04T18:00:00Z")); // change alert, no reminder yet
    await s.scan(at("2027-06-07T11:59:00Z")); // still nothing new
    await s.scan(at("2027-06-07T12:00:00Z")); // reminder for the new deadline
    await s.scan(at("2027-06-07T12:05:00Z")); // replay: nothing
    expect(summary(await s.all())).toEqual([
      "2027-06-04T12:00:00.000Z deadline_reminder Reminder: Assignment X",
      "2027-06-04T18:00:00.000Z deadline_changed Deadline changed: Assignment X",
      "2027-06-07T12:00:00.000Z deadline_reminder Reminder: Assignment X",
    ]);
  });

  it("a removed due date is announced and stops reminders", async () => {
    const s = await student({
      timezone: "UTC",
      listing: [item("Y", exact("2027-06-05T12:00:00Z"), "2027-05-01T00:00:00Z")],
      importAt: at("2027-06-01T00:00:00Z"),
    });
    await s.sync([item("Y", null, "2027-05-01T00:00:00Z")], at("2027-06-02T00:00:00Z"));
    await s.scan(at("2027-06-04T12:00:00Z"));
    const ns = await s.all();
    expect(ns.map((n) => n.type)).toEqual(["deadline_changed"]);
    expect(ns[0]?.message).toBe("The due date was removed (was Sat, Jun 5, 12:00 PM (UTC)).");
  });

  it("nothing for turned-in work, removed work, or work imported by the first sync", async () => {
    const s = await student({
      timezone: "UTC",
      listing: [
        item("T", exact("2027-06-05T12:00:00Z"), "2027-06-01T00:00:00Z"),
        item("R", exact("2027-06-05T12:00:00Z"), "2027-06-01T00:00:00Z"),
      ],
      importAt: at("2027-06-01T00:00:00Z"),
    });
    await s.sync(
      [item("T", exact("2027-06-05T12:00:00Z"), "2027-06-01T00:00:00Z")],
      at("2027-06-02T00:00:00Z"),
      [
        {
          providerAssignmentId: "T",
          status: "turned_in",
          snapshot: {
            state: "TURNED_IN",
            late: false,
            assignedGrade: null,
            updateTime: null,
            url: null,
          },
        },
      ],
    );
    // T is turned in; R disappeared from Classroom. Both were "new" in the first import only.
    await s.scan(at("2027-06-04T12:00:00Z"));
    expect(await s.all()).toEqual([]);
  });

  it("an old assignment first read late (a course that failed before) is not announced as new", async () => {
    const s = await student({ timezone: "UTC", listing: [], importAt: at("2027-06-01T00:00:00Z") });
    await s.sync(
      [item("OLD", null, "2027-03-01T00:00:00Z"), item("NEW", null, "2027-06-02T00:00:00Z")],
      at("2027-06-02T01:00:00Z"),
    );
    await s.scan(at("2027-06-02T01:00:00Z"));
    expect((await s.all()).map((n) => n.title)).toEqual(["New assignment: Assignment NEW"]);
  });

  it("date-only deadlines and summaries wait for a known zone; exact ones don't", async () => {
    const s = await student({
      timezone: null,
      dailySummary: true,
      listing: [
        item("E", exact("2027-06-05T12:00:00Z"), "2027-05-01T00:00:00Z"),
        item("F", dateOnly("2027-06-05"), "2027-05-01T00:00:00Z"),
      ],
      importAt: at("2027-06-01T00:00:00Z"),
    });
    const r = await s.scan(at("2027-06-04T12:00:00Z"));
    expect(r.needsTimezone).toBe(2); // F's reminder and the summary
    expect((await s.all()).map((n) => n.title)).toEqual(["Reminder: Assignment E"]);
    expect((await s.all())[0]?.message).toBe("Due Sat, Jun 5, 12:00 PM (UTC).");
  });

  it("uses the browser-detected zone when none is chosen in Settings", async () => {
    const s = await student({
      timezone: null,
      detected: "Pacific/Kiritimati",
      listing: [item("G", dateOnly("2027-06-05"), "2027-05-01T00:00:00Z")],
      importAt: at("2027-06-01T00:00:00Z"),
    });
    // Kiritimati (UTC+14): 5 June starts 4 June 10:00Z; the 24 h reminder is due 3 June 10:00Z.
    await s.scan(at("2027-06-03T09:59:00Z"));
    expect(await s.all()).toEqual([]);
    await s.scan(at("2027-06-03T10:00:00Z"));
    expect((await s.all()).map((n) => n.title)).toEqual(["Reminder: Assignment G"]);
  });

  it("a changed lead time gives one more reminder, never a repeat of the same one", async () => {
    const s = await student({
      timezone: "UTC",
      leadHours: 48,
      listing: [item("H", exact("2027-06-05T12:00:00Z"), "2027-05-01T00:00:00Z")],
      importAt: at("2027-06-01T00:00:00Z"),
    });
    await s.scan(at("2027-06-03T12:00:00Z"));
    await updateUserSettings(db, s.userId, {
      preferences: {
        ...defaultPreferences,
        notifications: {
          ...defaultPreferences.notifications,
          reminderLeadHours: 6,
          dailySummary: false,
        },
      },
    });
    await s.scan(at("2027-06-05T05:59:00Z"));
    await s.scan(at("2027-06-05T06:00:00Z"));
    await s.scan(at("2027-06-05T06:00:00Z"));
    expect((await s.all()).map((n) => n.idempotencyKey.split(":").at(-1))).toEqual(["48h", "6h"]);
  });

  it("never touches another student's notifications", async () => {
    const a = await student({
      timezone: "UTC",
      listing: [item("I", exact("2027-06-05T12:00:00Z"), "2027-05-01T00:00:00Z")],
      importAt: at("2027-06-01T00:00:00Z"),
    });
    const b = await student({ timezone: "UTC", listing: [], importAt: at("2027-06-01T00:00:00Z") });
    await a.scan(at("2027-06-04T12:00:00Z"));
    await b.scan(at("2027-06-04T12:00:00Z"));
    expect(await a.all()).toHaveLength(1);
    expect(await b.all()).toEqual([]);
  });
});

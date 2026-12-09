import type { StoredDue } from "@acadely/database";
import { describe, expect, it } from "vitest";
import {
  changeMessage,
  describeDue,
  dueKey,
  reminderState,
  shortTitle,
  summaryCounts,
  summaryDate,
  summaryMessage,
} from "./rules";
import { localHour } from "./zoned";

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

describe("reminders for exact deadlines", () => {
  const due = exact("2027-05-10T12:00:00Z");

  it("fires exactly lead hours before, and not a minute earlier", () => {
    expect(reminderState(due, 24, at("2027-05-09T11:59:00Z"), "UTC")).toBe("not_yet");
    expect(reminderState(due, 24, at("2027-05-09T12:00:00Z"), "UTC")).toBe("due");
    expect(reminderState(due, 1, at("2027-05-10T10:59:00Z"), "UTC")).toBe("not_yet");
    expect(reminderState(due, 1, at("2027-05-10T11:00:00Z"), "UTC")).toBe("due");
  });

  it("a reminder missed while the worker was down is still sent before the deadline", () => {
    expect(reminderState(due, 72, at("2027-05-10T11:59:00Z"), "UTC")).toBe("due");
  });

  it("nothing after the deadline", () => {
    expect(reminderState(due, 24, at("2027-05-10T12:00:00Z"), "UTC")).toBe("passed");
  });

  it("doesn't need the student's zone", () => {
    expect(reminderState(due, 24, at("2027-05-09T12:00:00Z"), null)).toBe("due");
  });

  it("across a DST change, 24 hours means 24 elapsed hours, not the same wall-clock time", () => {
    // Due Sun 14 Mar 2027, 23:59 EDT (03:59Z on the 15th). New York switched to DST that
    // morning, so 24 h earlier is Sat 13 Mar, 22:59 EST: a different wall-clock hour.
    const dst = exact("2027-03-15T03:59:00Z");
    const fire = Date.parse("2027-03-14T03:59:00Z");
    expect(reminderState(dst, 24, new Date(fire - MIN), "America/New_York")).toBe("not_yet");
    expect(reminderState(dst, 24, new Date(fire), "America/New_York")).toBe("due");
    expect(localHour(new Date(fire), "America/New_York")).toBe(22);
  });
});

describe("reminders for date-only deadlines (no time given)", () => {
  const due = dateOnly("2027-01-10");

  it("can't be scheduled without the student's zone", () => {
    expect(reminderState(due, 24, at("2027-01-09T12:00:00Z"), null)).toBe("needs_timezone");
  });

  it("count from the start of the due day in the student's zone", () => {
    // New York: 10 Jan starts at 05:00Z, so 24 h earlier is 9 Jan 05:00Z.
    const tz = "America/New_York";
    expect(reminderState(due, 24, at("2027-01-09T04:59:00Z"), tz)).toBe("not_yet");
    expect(reminderState(due, 24, at("2027-01-09T05:00:00Z"), tz)).toBe("due");
    // The whole due day is still "not passed": the deadline could be any time that day.
    expect(reminderState(due, 24, at("2027-01-11T04:59:00Z"), tz)).toBe("due");
    expect(reminderState(due, 24, at("2027-01-11T05:00:00Z"), tz)).toBe("passed");
  });

  it("date line: the same date-only deadline is reminded 25 hours apart east and west", () => {
    // Kiritimati (UTC+14): 10 Jan starts 9 Jan 10:00Z → 24 h reminder at 8 Jan 10:00Z.
    // Pago Pago (UTC−11): 10 Jan starts 10 Jan 11:00Z → 24 h reminder at 9 Jan 11:00Z.
    expect(reminderState(due, 24, at("2027-01-08T09:59:00Z"), "Pacific/Kiritimati")).toBe(
      "not_yet",
    );
    expect(reminderState(due, 24, at("2027-01-08T10:00:00Z"), "Pacific/Kiritimati")).toBe("due");
    expect(reminderState(due, 24, at("2027-01-09T10:59:00Z"), "Pacific/Pago_Pago")).toBe("not_yet");
    expect(reminderState(due, 24, at("2027-01-09T11:00:00Z"), "Pacific/Pago_Pago")).toBe("due");
    // And it passes when each zone's 10 Jan ends.
    expect(reminderState(due, 24, at("2027-01-10T10:00:00Z"), "Pacific/Kiritimati")).toBe("passed");
    expect(reminderState(due, 24, at("2027-01-11T10:59:00Z"), "Pacific/Pago_Pago")).toBe("due");
  });

  it("a due day whose midnight doesn't exist (Santiago DST) starts at 01:00 local", () => {
    // 5 Sep 2027 starts at 04:00Z; a 1-hour reminder is due from 03:00Z.
    const d = dateOnly("2027-09-05");
    expect(reminderState(d, 1, at("2027-09-05T02:59:00Z"), "America/Santiago")).toBe("not_yet");
    expect(reminderState(d, 1, at("2027-09-05T03:00:00Z"), "America/Santiago")).toBe("due");
  });
});

describe("idempotency keys", () => {
  it("differ when the deadline moves, so a changed deadline gets its own reminder", () => {
    expect(dueKey(exact("2027-05-10T12:00:00Z"))).not.toBe(dueKey(exact("2027-05-11T12:00:00Z")));
    expect(dueKey(dateOnly("2027-05-10"))).toBe("date-2027-05-10");
    expect(dueKey(dateOnly("2027-05-10"))).not.toBe(dueKey(exact("2027-05-10T00:00:00Z")));
  });
});

describe("messages", () => {
  it("show exact deadlines in the student's zone, on the right side of the date line", () => {
    const d = exact("2027-01-10T04:59:00Z");
    expect(describeDue(d, "Pacific/Kiritimati")).toBe("Sun, Jan 10, 6:59 PM (Pacific/Kiritimati)");
    expect(describeDue(d, "Pacific/Pago_Pago")).toBe("Sat, Jan 9, 5:59 PM (Pacific/Pago_Pago)");
    expect(describeDue(d, null)).toBe("Sun, Jan 10, 4:59 AM (UTC)");
  });

  it("never give a date-only deadline a time, and never shift its date", () => {
    const d = dateOnly("2027-01-10");
    for (const tz of ["Pacific/Kiritimati", "Pacific/Pago_Pago", null])
      expect(describeDue(d, tz)).toBe("Sun, Jan 10 (date only, no time given)");
  });

  it("describe moved, added and removed deadlines", () => {
    const a = exact("2027-05-10T12:00:00Z");
    const b = exact("2027-05-12T12:00:00Z");
    expect(changeMessage(a, b, "UTC")).toBe(
      "Was Mon, May 10, 12:00 PM (UTC). Now Wed, May 12, 12:00 PM (UTC).",
    );
    expect(changeMessage(null, b, "UTC")).toBe(
      "A due date was added: Wed, May 12, 12:00 PM (UTC).",
    );
    expect(changeMessage(a, null, "UTC")).toBe(
      "The due date was removed (was Mon, May 10, 12:00 PM (UTC)).",
    );
  });

  it("shortens long titles", () => {
    expect(shortTitle("  a   b ")).toBe("a b");
    expect(shortTitle("x".repeat(150))).toHaveLength(100);
  });
});

describe("daily summary", () => {
  const tz = "America/New_York";
  const now = at("2027-05-10T13:00:00Z"); // Mon 10 May, 09:00 EDT

  it("counts open work by the student's calendar day", () => {
    const c = summaryCounts(
      [
        exact("2027-05-11T03:59:00Z"), // 10 May 23:59 local: today
        dateOnly("2027-05-10"), // today
        exact("2027-05-11T15:00:00Z"), // tomorrow
        dateOnly("2027-05-17"), // within 7 days
        dateOnly("2027-05-18"), // beyond
        exact("2027-05-10T12:00:00Z"), // passed an hour ago: overdue
        dateOnly("2027-05-03"), // 7 days ago: overdue, counted
        dateOnly("2027-05-02"), // 8 days ago: too old to count
      ],
      now,
      tz,
    );
    expect(c).toEqual({ dueToday: 2, dueTomorrow: 1, laterThisWeek: 1, overdue: 2 });
    expect(summaryMessage(c)).toBe(
      "2 due today · 1 due tomorrow · 1 more in the next 7 days · 2 deadlines missed in the last 7 days.",
    );
  });

  it("says nothing on an empty day", () => {
    expect(summaryMessage(summaryCounts([dateOnly("2027-06-30")], now, tz))).toBeNull();
  });

  it("is keyed by the local date and only exists from 07:00 local", () => {
    const t = at("2027-01-09T18:00:00Z");
    // Kiritimati: Sun 10 Jan 08:00. Pago Pago: Sat 9 Jan 07:00. Same instant, different days.
    expect(summaryDate(t, "Pacific/Kiritimati", localHour(t, "Pacific/Kiritimati"))).toBe(
      "2027-01-10",
    );
    expect(summaryDate(t, "Pacific/Pago_Pago", localHour(t, "Pacific/Pago_Pago"))).toBe(
      "2027-01-09",
    );
    const early = at("2027-01-09T17:59:00Z"); // Pago Pago 06:59
    expect(summaryDate(early, "Pacific/Pago_Pago", localHour(early, "Pacific/Pago_Pago"))).toBe(
      null,
    );
  });
});

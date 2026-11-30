import type { DueDate } from "@acadely/shared-types";
import { describe, expect, it } from "vitest";
import {
  addCalendarDays,
  calendarDateIn,
  calendarDaysBetween,
  deadlineState,
  dueCalendarDate,
  formatDue,
  isOpen,
  isValidTimeZone,
} from "./deadline";

const exact = (instant: string): DueDate => ({
  date: instant.slice(0, 10),
  time: instant.slice(11, 19),
  timezone: "UTC",
  instant,
  origin: "classroom_structured",
});

const dateOnly = (date: string): DueDate => ({
  date,
  time: null,
  timezone: "UTC",
  instant: null,
  origin: "text_extracted",
});

describe("calendar helpers", () => {
  it("computes calendar days across month and year boundaries", () => {
    expect(calendarDaysBetween("2026-12-31", "2027-01-02")).toBe(2);
    expect(calendarDaysBetween("2026-03-02", "2026-02-27")).toBe(-3);
    expect(addCalendarDays("2028-02-28", 1)).toBe("2028-02-29"); // leap year
  });

  it("is not affected by DST transitions", () => {
    // US clocks spring forward on 2026-03-08.
    expect(calendarDaysBetween("2026-03-07", "2026-03-09")).toBe(2);
    const justAfter = new Date("2026-03-08T07:30:00Z"); // 03:30 EDT
    expect(calendarDateIn(justAfter, "America/New_York")).toBe("2026-03-08");
  });

  it("validates IANA zones", () => {
    expect(isValidTimeZone("Asia/Karachi")).toBe(true);
    expect(isValidTimeZone("Mars/Olympus")).toBe(false);
  });
});

describe("exact deadlines", () => {
  it("converts to the student's zone (23:59 UTC is the next morning in Karachi)", () => {
    const due = exact("2026-12-03T23:59:00Z");
    expect(dueCalendarDate(due, "Asia/Karachi")).toBe("2026-12-04");
    expect(dueCalendarDate(due, "America/Los_Angeles")).toBe("2026-12-03");
    const f = formatDue(due, new Date("2026-12-01T12:00:00Z"), "Asia/Karachi");
    expect(f.label).toBe("Fri, Dec 4, 4:59 AM");
    expect(f.dateOnly).toBe(false);
    expect(f.sourceValue).toBe("2026-12-03 23:59 (UTC)");
  });

  it("is overdue one minute after the instant, not at the end of the day", () => {
    const due = exact("2026-12-03T10:00:00Z");
    expect(deadlineState(due, new Date("2026-12-03T09:59:00Z"), "UTC")).toBe("due_today");
    expect(deadlineState(due, new Date("2026-12-03T10:01:00Z"), "UTC")).toBe("overdue");
  });
});

describe("date-only deadlines", () => {
  it("never moves to another day, whatever the student's zone", () => {
    const due = dateOnly("2026-12-03");
    for (const tz of ["Pacific/Kiritimati", "Pacific/Pago_Pago", "Asia/Karachi", "UTC"]) {
      expect(dueCalendarDate(due, tz)).toBe("2026-12-03");
      expect(formatDue(due, new Date("2026-12-01T00:00:00Z"), tz).label).toBe("Thu, Dec 3");
    }
  });

  it("is reported as date-only, with no invented time", () => {
    const f = formatDue(dateOnly("2026-12-03"), new Date("2026-12-01T00:00:00Z"), "UTC");
    expect(f.dateOnly).toBe(true);
    expect(f.label).not.toMatch(/AM|PM|:/);
    expect(f.sourceValue).toBe("2026-12-03 (UTC)");
  });

  it("is due today for the whole calendar day and overdue only the day after", () => {
    const due = dateOnly("2026-12-03");
    expect(deadlineState(due, new Date("2026-12-03T23:00:00Z"), "UTC")).toBe("due_today");
    expect(deadlineState(due, new Date("2026-12-04T00:30:00Z"), "UTC")).toBe("overdue");
  });
});

describe("deadline states", () => {
  const now = new Date("2026-12-01T12:00:00Z");
  it("classifies none / soon / upcoming", () => {
    expect(deadlineState(null, now, "UTC")).toBe("none");
    expect(deadlineState(dateOnly("2026-12-08"), now, "UTC")).toBe("due_soon");
    expect(deadlineState(dateOnly("2026-12-09"), now, "UTC")).toBe("upcoming");
  });

  it("formats relative days", () => {
    expect(formatDue(dateOnly("2026-12-02"), now, "UTC").relative).toBe("tomorrow");
    expect(formatDue(dateOnly("2026-11-28"), now, "UTC").relative).toBe("3 days ago");
  });

  it("treats submitted work as closed", () => {
    expect(isOpen("turned_in")).toBe(false);
    expect(isOpen("in_progress")).toBe(true);
  });
});

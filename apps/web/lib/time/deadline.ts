import type { AssignmentStatus, DueDate } from "@acadely/shared-types";

/**
 * Deadline logic. Rules (docs/database.md, "zero guessing"):
 * - An exact deadline (`instant`) is converted to the student's time zone.
 * - A date-only deadline is a calendar date. It is never given a time and never
 *   shifted across time zones; it's compared as a calendar date against "today"
 *   in the student's zone.
 */

const DAY_MS = 86_400_000;
export const DUE_SOON_DAYS = 7;

export function isValidTimeZone(tz: string): boolean {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

/** Calendar date (YYYY-MM-DD) of an instant, as seen in `tz`. */
export function calendarDateIn(instant: Date, tz: string): string {
  // en-CA formats as YYYY-MM-DD.
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: tz,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(instant);
}

/** Whole calendar days from `from` to `to` (both YYYY-MM-DD). Negative if `to` is earlier. */
export function calendarDaysBetween(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY_MS);
}

/** The calendar date a deadline falls on, for the student. */
export function dueCalendarDate(due: DueDate, tz: string): string {
  return due.instant ? calendarDateIn(new Date(due.instant), tz) : due.date;
}

/** Submitted or completed work is never "overdue". */
export function isOpen(status: AssignmentStatus): boolean {
  return status === "not_started" || status === "in_progress";
}

export type DeadlineState = "none" | "overdue" | "due_today" | "due_soon" | "upcoming";

export function deadlineState(due: DueDate | null, now: Date, tz: string): DeadlineState {
  if (!due) return "none";
  const today = calendarDateIn(now, tz);
  const dueDay = dueCalendarDate(due, tz);
  const days = calendarDaysBetween(today, dueDay);

  if (due.instant) {
    if (Date.parse(due.instant) < now.getTime()) return "overdue";
  } else if (days < 0) {
    return "overdue";
  }
  if (days === 0) return "due_today";
  if (days <= DUE_SOON_DAYS) return "due_soon";
  return "upcoming";
}

export interface FormattedDue {
  /** e.g. "Tue, Dec 3, 11:59 PM" or "Tue, Dec 3" for date-only. */
  label: string;
  /** e.g. "in 2 days", "today", "3 days ago". */
  relative: string;
  /** True when the source gave no time. The UI says so instead of inventing one. */
  dateOnly: boolean;
  /** The original value as the source expressed it, for a tooltip. */
  sourceValue: string;
}

export function formatDue(due: DueDate, now: Date, tz: string): FormattedDue {
  const today = calendarDateIn(now, tz);
  const dueDay = dueCalendarDate(due, tz);
  const days = calendarDaysBetween(today, dueDay);
  const relative =
    days === 0
      ? "today"
      : days === 1
        ? "tomorrow"
        : days === -1
          ? "yesterday"
          : days > 0
            ? `in ${days} days`
            : `${-days} days ago`;
  const sourceValue = `${due.date}${due.time ? ` ${due.time.slice(0, 5)}` : ""} (${due.timezone})`;

  if (due.instant) {
    const label = new Intl.DateTimeFormat("en-US", {
      timeZone: tz,
      weekday: "short",
      month: "short",
      day: "numeric",
      hour: "numeric",
      minute: "2-digit",
    }).format(new Date(due.instant));
    return { label, relative, dateOnly: false, sourceValue };
  }

  // Date-only: format the calendar date itself (anchored at UTC midnight, formatted
  // in UTC) so no time-zone conversion can move it to another day.
  const label = new Intl.DateTimeFormat("en-US", {
    timeZone: "UTC",
    weekday: "short",
    month: "short",
    day: "numeric",
  }).format(new Date(`${due.date}T00:00:00Z`));
  return { label, relative, dateOnly: true, sourceValue };
}

/** "Mon, Dec 2" style label for a YYYY-MM-DD calendar date. */
export function formatCalendarDate(date: string, opts?: Intl.DateTimeFormatOptions): string {
  return new Intl.DateTimeFormat("en-US", {
    timeZone: "UTC",
    weekday: "short",
    month: "short",
    day: "numeric",
    ...opts,
  }).format(new Date(`${date}T00:00:00Z`));
}

/** Shift a YYYY-MM-DD date by whole days. */
export function addCalendarDays(date: string, days: number): string {
  return new Date(Date.parse(`${date}T00:00:00Z`) + days * DAY_MS).toISOString().slice(0, 10);
}

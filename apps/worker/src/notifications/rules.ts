import type { StoredDue } from "@acadely/database";
import { addDays, calendarDateIn, formatCalendarDate, formatInstant, startOfDay } from "./zoned";

/**
 * Deterministic notification rules (docs/architecture.md §7: notification creation and
 * dedupe are code, never the model). Every function here is pure; the scan supplies `now`.
 */

const HOUR_MS = 3_600_000;
const DAY_MS = 24 * HOUR_MS;

/** Deadline changes and new assignments older than this aren't announced. */
export const ANNOUNCE_WINDOW_DAYS = 7;
/** The daily summary is created from this local hour on (07:00 in the student's zone). */
export const SUMMARY_HOUR = 7;
/** Overdue work counted in the daily summary: due within this many past days. */
export const SUMMARY_OVERDUE_DAYS = 7;
/** Days after today counted as "this week" in the daily summary. */
export const SUMMARY_AHEAD_DAYS = 7;

const MAX_TITLE = 100;

export function shortTitle(title: string): string {
  const t = title.trim().replace(/\s+/g, " ");
  return t.length > MAX_TITLE ? `${t.slice(0, MAX_TITLE - 1)}…` : t;
}

/** Stable text form of a deadline, used inside idempotency keys. */
export function dueKey(due: StoredDue): string {
  return due.instant ? due.instant : `date-${due.date}`;
}

/**
 * The earliest moment the deadline can fall on.
 * - Exact deadline: its instant.
 * - Date-only deadline (Classroom gave no time): the start of that calendar day in the
 *   student's zone. No time is invented for the deadline itself; reminding relative to the
 *   earliest possible moment means a reminder is never late. Null without a known zone.
 */
export function earliestDueMoment(due: StoredDue, tz: string | null): Date | null {
  if (due.instant) return new Date(due.instant);
  return tz ? startOfDay(due.date, tz) : null;
}

/** True once the deadline is over: the instant has passed, or the due day has ended. */
export function deadlinePassed(due: StoredDue, now: Date, tz: string | null): boolean | null {
  if (due.instant) return now.getTime() >= Date.parse(due.instant);
  if (!tz) return null;
  return calendarDateIn(now, tz) > due.date;
}

export type ReminderState = "not_yet" | "due" | "passed" | "needs_timezone";

/**
 * Whether a reminder `leadHours` before the deadline should exist at `now`.
 * Lead hours are real elapsed hours, so across a DST change "24 hours before" is 24 hours,
 * not the same wall-clock time on the previous day. A reminder missed while the worker was
 * down is still sent, as long as the deadline hasn't passed.
 */
export function reminderState(
  due: StoredDue,
  leadHours: number,
  now: Date,
  tz: string | null,
): ReminderState {
  const passed = deadlinePassed(due, now, tz);
  const earliest = earliestDueMoment(due, tz);
  if (passed === null || earliest === null) return "needs_timezone";
  if (passed) return "passed";
  return now.getTime() >= earliest.getTime() - leadHours * HOUR_MS ? "due" : "not_yet";
}

/** How a deadline reads in a notification, in the student's zone (UTC when unknown). */
export function describeDue(due: StoredDue, tz: string | null): string {
  if (due.instant) {
    const zone = tz ?? "UTC";
    return `${formatInstant(new Date(due.instant), zone)} (${zone})`;
  }
  return `${formatCalendarDate(due.date)} (date only, no time given)`;
}

export function reminderMessage(due: StoredDue, tz: string | null): string {
  return `Due ${describeDue(due, tz)}.`;
}

export function changeMessage(
  before: StoredDue | null,
  after: StoredDue | null,
  tz: string | null,
) {
  if (before && after) return `Was ${describeDue(before, tz)}. Now ${describeDue(after, tz)}.`;
  if (after) return `A due date was added: ${describeDue(after, tz)}.`;
  if (before) return `The due date was removed (was ${describeDue(before, tz)}).`;
  return "The due date changed.";
}

export function detectedMessage(due: StoredDue | null, tz: string | null): string {
  return due ? `Due ${describeDue(due, tz)}.` : "No due date.";
}

export interface SummaryCounts {
  dueToday: number;
  dueTomorrow: number;
  /** Due after tomorrow, within SUMMARY_AHEAD_DAYS of today. */
  laterThisWeek: number;
  /** Deadline passed within the last SUMMARY_OVERDUE_DAYS days. */
  overdue: number;
}

/** Counts open work by the student's calendar day. Deadlines are never shifted. */
export function summaryCounts(dues: StoredDue[], now: Date, tz: string): SummaryCounts {
  const today = calendarDateIn(now, tz);
  const tomorrow = addDays(today, 1);
  const lastAhead = addDays(today, SUMMARY_AHEAD_DAYS);
  const firstOverdue = addDays(today, -SUMMARY_OVERDUE_DAYS);
  const c: SummaryCounts = { dueToday: 0, dueTomorrow: 0, laterThisWeek: 0, overdue: 0 };
  for (const due of dues) {
    const day = due.instant ? calendarDateIn(new Date(due.instant), tz) : due.date;
    if (deadlinePassed(due, now, tz)) {
      if (day >= firstOverdue) c.overdue += 1;
    } else if (day === today) c.dueToday += 1;
    else if (day === tomorrow) c.dueTomorrow += 1;
    else if (day <= lastAhead) c.laterThisWeek += 1;
  }
  return c;
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** Null when there is nothing to report: no summary is created on an empty day. */
export function summaryMessage(c: SummaryCounts): string | null {
  const parts: string[] = [];
  if (c.dueToday) parts.push(`${c.dueToday} due today`);
  if (c.dueTomorrow) parts.push(`${c.dueTomorrow} due tomorrow`);
  if (c.laterThisWeek) parts.push(`${c.laterThisWeek} more in the next ${SUMMARY_AHEAD_DAYS} days`);
  if (c.overdue)
    parts.push(
      `${plural(c.overdue, "deadline", "deadlines")} missed in the last ${SUMMARY_OVERDUE_DAYS} days`,
    );
  return parts.length ? `${parts.join(" · ")}.` : null;
}

/** The daily summary for `now` exists from SUMMARY_HOUR local time; keyed by the local date. */
export function summaryDate(now: Date, tz: string, hour: number): string | null {
  return hour >= SUMMARY_HOUR ? calendarDateIn(now, tz) : null;
}

export function withinAnnounceWindow(at: Date, now: Date): boolean {
  return now.getTime() - at.getTime() <= ANNOUNCE_WINDOW_DAYS * DAY_MS;
}

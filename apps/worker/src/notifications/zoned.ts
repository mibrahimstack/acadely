/**
 * Time-zone helpers for background notifications. Pure functions over the platform's IANA
 * database (Intl); no offsets are hard-coded, so DST and date-line zones follow tzdata.
 */

const DAY_MS = 86_400_000;
const HOUR_MS = 3_600_000;

const dateFormatters = new Map<string, Intl.DateTimeFormat>();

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
  let f = dateFormatters.get(tz);
  if (!f) {
    // en-CA formats as YYYY-MM-DD.
    f = new Intl.DateTimeFormat("en-CA", {
      timeZone: tz,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    });
    dateFormatters.set(tz, f);
  }
  return f.format(instant);
}

/** Local hour (0–23) of an instant in `tz`. */
export function localHour(instant: Date, tz: string): number {
  const h = new Intl.DateTimeFormat("en-US", {
    timeZone: tz,
    hour: "numeric",
    hourCycle: "h23",
  }).format(instant);
  return Number(h);
}

/** Shift a YYYY-MM-DD date by whole days. */
export function addDays(date: string, days: number): string {
  return new Date(Date.parse(`${date}T00:00:00Z`) + days * DAY_MS).toISOString().slice(0, 10);
}

/**
 * The first instant of calendar day `date` in `tz`: the earliest moment whose local date is
 * `date`. Found by binary search rather than by assuming midnight exists, because in some
 * zones a DST change skips local midnight (the day then starts at 01:00).
 *
 * UTC offsets range from −12:00 to +14:00, so the day starts somewhere in
 * [date 00:00Z − 14h, date 00:00Z + 12h]; the search bounds sit one hour outside that.
 */
export function startOfDay(date: string, tz: string): Date {
  const midnightUtc = Date.parse(`${date}T00:00:00Z`);
  let lo = midnightUtc - 15 * HOUR_MS; // local date is certainly earlier than `date`
  let hi = midnightUtc + 13 * HOUR_MS; // local date is certainly `date`
  // Invariant: local(lo) < date <= local(hi). Transitions happen on whole minutes.
  while (hi - lo > 60_000) {
    const mid = lo + Math.floor((hi - lo) / 2 / 60_000) * 60_000;
    if (calendarDateIn(new Date(mid), tz) < date) lo = mid;
    else hi = mid;
  }
  return new Date(hi);
}

/** "Fri, Dec 12, 11:59 PM" in `tz`. */
export function formatInstant(instant: Date, tz: string): string {
  return new Intl.DateTimeFormat("en-US", {
    timeZone: tz,
    weekday: "short",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  }).format(instant);
}

/** "Fri, Dec 12" for a calendar date. Formatted in UTC so no zone can move it. */
export function formatCalendarDate(date: string): string {
  return new Intl.DateTimeFormat("en-US", {
    timeZone: "UTC",
    weekday: "short",
    month: "short",
    day: "numeric",
  }).format(new Date(`${date}T00:00:00Z`));
}

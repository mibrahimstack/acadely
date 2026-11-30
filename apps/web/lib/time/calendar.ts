import { addCalendarDays } from "./deadline";

/** ISO weekday for a YYYY-MM-DD date: 1 = Monday … 7 = Sunday. */
export function isoWeekday(date: string): number {
  const d = new Date(`${date}T00:00:00Z`).getUTCDay();
  return d === 0 ? 7 : d;
}

/** Monday of the week containing `date`. Weeks start on Monday (ISO 8601). */
export function startOfWeek(date: string): string {
  return addCalendarDays(date, 1 - isoWeekday(date));
}

export function startOfMonth(date: string): string {
  return `${date.slice(0, 7)}-01`;
}

/** Same day-of-month in another month, clamped to the month's length. */
export function addMonths(date: string, months: number): string {
  const [y, m] = [Number(date.slice(0, 4)), Number(date.slice(5, 7))];
  const total = y * 12 + (m - 1) + months;
  const ny = Math.floor(total / 12);
  const nm = (total % 12) + 1;
  const daysInMonth = new Date(Date.UTC(ny, nm, 0)).getUTCDate();
  const day = Math.min(Number(date.slice(8, 10)), daysInMonth);
  return `${String(ny).padStart(4, "0")}-${String(nm).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

/** Full weeks (Mon–Sun) covering the month of `date`: 4 to 6 rows of 7 dates. */
export function monthGrid(date: string): string[][] {
  const first = startOfMonth(date);
  const nextMonth = startOfMonth(addMonths(first, 1));
  const weeks: string[][] = [];
  let cursor = startOfWeek(first);
  while (cursor < nextMonth) {
    weeks.push(Array.from({ length: 7 }, (_, i) => addCalendarDays(cursor, i)));
    cursor = addCalendarDays(cursor, 7);
  }
  return weeks;
}

export function weekDays(date: string): string[] {
  const start = startOfWeek(date);
  return Array.from({ length: 7 }, (_, i) => addCalendarDays(start, i));
}

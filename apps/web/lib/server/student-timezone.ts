import "server-only";
import { cookies } from "next/headers";
import { isValidTimeZone } from "@/lib/time/deadline";

export const TIMEZONE_COOKIE = "acadely_tz";
export const FALLBACK_TIMEZONE = "UTC";

/**
 * The student's IANA time zone. It comes from a cookie that the browser sets on the
 * first visit (TimezoneCookie) and that the student can override in Settings. Until the
 * cookie exists, UTC is used and the UI says so. The zone is never guessed from IP.
 */
export async function getStudentTimeZone(): Promise<{ timezone: string; known: boolean }> {
  const value = (await cookies()).get(TIMEZONE_COOKIE)?.value;
  if (value && isValidTimeZone(value)) return { timezone: value, known: true };
  return { timezone: FALLBACK_TIMEZONE, known: false };
}

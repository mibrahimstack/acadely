"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";

const COOKIE = "acadely_tz";
const MANUAL_COOKIE = "acadely_tz_manual";
const ONE_YEAR_SECONDS = 365 * 24 * 60 * 60;

function readCookie(name: string): string | undefined {
  return document.cookie
    .split("; ")
    .find((c) => c.startsWith(`${name}=`))
    ?.split("=")[1];
}

export function writeTimezoneCookie(timezone: string, manual: boolean) {
  const attrs = `path=/; max-age=${ONE_YEAR_SECONDS}; samesite=lax`;
  document.cookie = `${COOKIE}=${encodeURIComponent(timezone)}; ${attrs}`;
  document.cookie = `${MANUAL_COOKIE}=${manual ? "1" : "0"}; ${attrs}`;
}

/**
 * Stores the browser's time zone in a cookie so server-rendered pages show deadlines in
 * the student's zone. A zone chosen in Settings (manual) is never overwritten.
 */
export function TimezoneCookie() {
  const router = useRouter();
  useEffect(() => {
    if (readCookie(MANUAL_COOKIE) === "1") return;
    const browserZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    const current = readCookie(COOKIE);
    if (browserZone && decodeURIComponent(current ?? "") !== browserZone) {
      writeTimezoneCookie(browserZone, false);
      router.refresh();
    }
  }, [router]);
  return null;
}

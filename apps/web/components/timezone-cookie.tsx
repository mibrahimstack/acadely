"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { apiFetch } from "@/lib/client/api";

const COOKIE = "acadely_tz";
const MANUAL_COOKIE = "acadely_tz_manual";
const ONE_YEAR_SECONDS = 365 * 24 * 60 * 60;
const REPORTED_KEY = "acadely_tz_reported";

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
 *
 * With `report` (signed-in workspace only), the browser's zone is also sent to the server
 * once per tab session, for background reminders and summaries (Phase 8).
 */
export function TimezoneCookie({ report = false }: { report?: boolean }) {
  const router = useRouter();
  useEffect(() => {
    if (!report) return;
    const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    if (!zone || sessionStorage.getItem(REPORTED_KEY) === zone) return;
    apiFetch("/api/settings/detected-timezone", { method: "POST", body: { timezone: zone } })
      .then(() => sessionStorage.setItem(REPORTED_KEY, zone))
      .catch(() => {
        // Not critical: exact deadlines are reminded without it; the next visit retries.
      });
  }, [report]);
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

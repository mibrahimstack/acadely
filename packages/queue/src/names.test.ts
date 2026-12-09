import { describe, expect, it } from "vitest";
import { defaultJobOptions, queueNames } from "./names";

describe("queue defaults", () => {
  it("keeps failed jobs for inspection (dead-letter behaviour)", () => {
    expect(defaultJobOptions.removeOnFail).toBe(false);
    expect(defaultJobOptions.attempts).toBeGreaterThan(1);
  });
  it("has unique queue names", () => {
    const names = Object.values(queueNames);
    expect(new Set(names).size).toBe(names.length);
  });
});

describe("sync job ids", async () => {
  const { syncJobId, SYNC_DEDUPE_MS } = await import("./jobs");
  it("dedupes within a window and never contains a colon", () => {
    const t = 1_800_000_000_000;
    const windowStart = t - (t % SYNC_DEDUPE_MS);
    expect(syncJobId("u1", windowStart)).toBe(syncJobId("u1", windowStart + SYNC_DEDUPE_MS - 1));
    expect(syncJobId("u1", windowStart)).not.toBe(syncJobId("u1", windowStart + SYNC_DEDUPE_MS));
    expect(syncJobId("u1", t)).not.toContain(":");
  });
});

describe("notification scan job ids", async () => {
  const { notificationScanJobId, NOTIFICATION_SCAN_DEDUPE_MS } = await import("./jobs");
  it("dedupes within a window, separates students, never contains a colon", () => {
    const t = 1_800_000_000_000;
    const start = t - (t % NOTIFICATION_SCAN_DEDUPE_MS);
    expect(notificationScanJobId("u1", start)).toBe(
      notificationScanJobId("u1", start + NOTIFICATION_SCAN_DEDUPE_MS - 1),
    );
    expect(notificationScanJobId("u1", start)).not.toBe(
      notificationScanJobId("u1", start + NOTIFICATION_SCAN_DEDUPE_MS),
    );
    expect(notificationScanJobId("u1", t)).not.toBe(notificationScanJobId("u2", t));
    expect(notificationScanJobId("u1", t)).not.toContain(":");
  });
});

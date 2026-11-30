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

describe("course sync job ids", async () => {
  const { courseSyncJobId, COURSE_SYNC_DEDUPE_MS } = await import("./jobs");
  it("dedupes within a window and never contains a colon", () => {
    const t = 1_800_000_000_000;
    expect(courseSyncJobId("u1", t)).toBe(
      courseSyncJobId("u1", t + COURSE_SYNC_DEDUPE_MS - (t % COURSE_SYNC_DEDUPE_MS) - 1),
    );
    expect(courseSyncJobId("u1", t)).not.toBe(courseSyncJobId("u1", t + COURSE_SYNC_DEDUPE_MS));
    expect(courseSyncJobId("u1", t)).not.toContain(":");
  });
});

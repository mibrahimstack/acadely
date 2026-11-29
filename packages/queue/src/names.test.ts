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

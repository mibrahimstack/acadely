import { describe, expect, it } from "vitest";
import { settingsSchema } from "./settings";

const valid = {
  displayName: "Sam",
  timezone: "Asia/Karachi",
  notifications: { browser: false, email: false, reminderLeadHours: 24, dailySummary: true },
  ai: { provider: "ollama" as const, model: "llama3.1:8b" },
};

describe("settingsSchema", () => {
  it("accepts valid settings", () => {
    expect(settingsSchema.safeParse(valid).success).toBe(true);
  });

  it("rejects an unknown time zone", () => {
    const r = settingsSchema.safeParse({ ...valid, timezone: "Mars/Olympus" });
    expect(r.success).toBe(false);
  });

  it("rejects reminder times outside the allowed list", () => {
    const r = settingsSchema.safeParse({
      ...valid,
      notifications: { ...valid.notifications, reminderLeadHours: 5 },
    });
    expect(r.success).toBe(false);
  });

  it("rejects providers that aren't implemented", () => {
    const r = settingsSchema.safeParse({ ...valid, ai: { provider: "openai", model: "x" } });
    expect(r.success).toBe(false);
  });
});

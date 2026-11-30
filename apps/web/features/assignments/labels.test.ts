import type { AssignmentSummary } from "@acadely/shared-types";
import { describe, expect, it } from "vitest";
import { compareByDue, isOverdue, needsReview } from "./labels";

const base: AssignmentSummary = {
  id: "a",
  courseId: "c",
  title: "A",
  due: null,
  status: "not_started",
  verificationStatus: "analyzed",
  sourceStatus: "available",
  source: {
    provider: "google_classroom",
    url: null,
    providerUpdatedAt: "",
    retrievedAt: "",
    version: 1,
  },
  maxPoints: null,
  taskProgress: { done: 0, total: 0 },
};
const at = (instant: string) => ({
  date: instant.slice(0, 10),
  time: instant.slice(11, 19),
  timezone: "UTC",
  instant,
  origin: "classroom_structured" as const,
});

describe("assignment helpers", () => {
  const now = new Date("2026-12-05T12:00:00Z");

  it("never marks submitted or removed work as overdue", () => {
    const past = { ...base, due: at("2026-12-01T10:00:00Z") };
    expect(isOverdue(past, now, "UTC")).toBe(true);
    expect(isOverdue({ ...past, status: "turned_in" }, now, "UTC")).toBe(false);
    expect(isOverdue({ ...past, sourceStatus: "unavailable" }, now, "UTC")).toBe(false);
  });

  it("sorts by deadline with no-deadline work last", () => {
    const list = [
      { ...base, id: "none", due: null },
      { ...base, id: "late", due: at("2026-12-10T10:00:00Z") },
      { ...base, id: "early", due: at("2026-12-06T10:00:00Z") },
    ];
    expect(list.sort(compareByDue("UTC")).map((a) => a.id)).toEqual(["early", "late", "none"]);
  });

  it("flags clarification, conflicts and failed validation for review", () => {
    expect(needsReview({ ...base, verificationStatus: "conflict" })).toBe(true);
    expect(needsReview({ ...base, verificationStatus: "analyzed" })).toBe(false);
  });
});

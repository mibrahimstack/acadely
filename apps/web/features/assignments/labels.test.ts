import type { AssignmentSummary } from "@acadely/shared-types";
import { describe, expect, it } from "vitest";
import { compareByDue, hasReadableInstructions, isOverdue, needsReview } from "./labels";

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

  it("has instructions to read only with a description or a file that was read", () => {
    const file = (processingStatus: "pending" | "processed" | "failed") => ({
      id: "f",
      fileName: "quiz.docx",
      fileType: "Word document",
      processingStatus,
      note: null,
    });
    const has = (originalDescription: string | null, files: ReturnType<typeof file>[]) =>
      hasReadableInstructions({ originalDescription, attachments: files });
    expect(has("Write an essay.", [])).toBe(true);
    expect(has(null, [file("pending")])).toBe(false);
    expect(has("  ", [file("failed")])).toBe(false);
    expect(has(null, [file("pending"), file("processed")])).toBe(true);
  });

  it("flags clarification, conflicts and failed validation for review", () => {
    expect(needsReview({ ...base, verificationStatus: "conflict" })).toBe(true);
    expect(needsReview({ ...base, verificationStatus: "no_instructions" })).toBe(true);
    expect(needsReview({ ...base, verificationStatus: "analyzed" })).toBe(false);
  });
});

import { describe, expect, it } from "vitest";
import { buildDemoWorkspace, evidenceIn, wholeWordIndex } from "./demo-data";

const ws = buildDemoWorkspace(new Date("2026-12-01T12:00:00Z"));

describe("demo data obeys the zero-guessing rules", () => {
  it("rejects evidence that isn't in the source verbatim", () => {
    expect(() => evidenceIn("abc", "xyz", "test")).toThrow(/not found verbatim/);
  });

  it("locates quotes on word boundaries, like the engine", () => {
    const src = "Implement a round-robin CPU scheduler in C.";
    expect(wholeWordIndex(src, "in C")).toBe(src.indexOf("in C."));
    expect(wholeWordIndex("round-robin CPU", "in C")).toBe(-1);
    expect(evidenceIn(src, "in C", "test").charStart).toBe(src.indexOf("in C."));
  });

  it("gives every verified requirement an evidence quote", () => {
    for (const a of ws.assignments) {
      for (const r of a.analysis?.requirements ?? []) {
        if (r.verification === "verified") expect(r.evidence, `${a.id}/${r.id}`).not.toBeNull();
      }
    }
  });

  it("only quotes descriptions at the recorded offsets", () => {
    for (const a of ws.assignments) {
      for (const r of a.analysis?.requirements ?? []) {
        const e = r.evidence;
        if (e && e.sourceLabel === "Classroom description") {
          expect(a.originalDescription?.slice(e.charStart, e.charEnd)).toBe(e.quote);
        }
      }
    }
  });

  it("never pairs a time with a deadline that has no instant", () => {
    for (const a of ws.assignments) {
      if (a.due && a.due.instant === null) expect(a.due.time).toBeNull();
    }
  });

  it("links tasks only to requirements that exist", () => {
    for (const a of ws.assignments) {
      const ids = new Set(a.analysis?.requirements.map((r) => r.id));
      for (const t of a.tasks) for (const rid of t.requirementIds) expect(ids.has(rid)).toBe(true);
    }
  });

  it("covers the evaluation scenarios the UI must render", () => {
    const statuses = new Set(ws.assignments.map((a) => a.verificationStatus));
    expect(statuses).toEqual(
      new Set(["analyzed", "needs_clarification", "conflict", "validation_failed"]),
    );
    expect(ws.assignments.some((a) => a.due === null)).toBe(true);
    expect(ws.assignments.some((a) => a.sourceStatus === "unavailable")).toBe(true);
    expect(ws.assignments.some((a) => a.analysis?.injectionWarning)).toBe(true);
  });
});

import { describe, expect, it } from "vitest";
import { buildDemoWorkspace, toSummary } from "@/features/demo/demo-data";
import { applyFilters, defaultFilters, filtersToParams, parseFilters } from "./filtering";

const now = new Date("2026-12-01T12:00:00Z");
const ws = buildDemoWorkspace(now);
const items = ws.assignments.map(toSummary);
const names = new Map(ws.courses.map((c) => [c.id, c.name]));

describe("assignment filters", () => {
  it("round-trips through URL params, omitting defaults", () => {
    const f = { ...defaultFilters, q: "lab", status: "all" as const };
    const params = filtersToParams(f);
    expect(params.toString()).toBe("q=lab&status=all");
    expect(parseFilters(params)).toEqual(f);
  });

  it("ignores invalid URL values", () => {
    const f = parseFilters(new URLSearchParams("status=hacked&sort=DROP&due=1"));
    expect(f).toEqual(defaultFilters);
  });

  it("hides submitted and removed work in the default (active) view", () => {
    const ids = applyFilters(items, defaultFilters, now, "UTC", names).map((a) => a.id);
    expect(ids).not.toContain("a_os_shell"); // turned in
    expect(ids).not.toContain("a_ml_practice"); // removed from Classroom
  });

  it("puts work without a deadline last when sorting by due date", () => {
    const list = applyFilters(items, defaultFilters, now, "UTC", names);
    expect(list.at(-1)?.due).toBeNull();
  });

  it("filters by text, course and missing deadline", () => {
    expect(
      applyFilters(items, { ...defaultFilters, q: "scheduler" }, now, "UTC", names).map(
        (a) => a.id,
      ),
    ).toEqual(["a_os_scheduler"]);
    expect(
      applyFilters(items, { ...defaultFilters, course: "c_la", status: "all" }, now, "UTC", names),
    ).toHaveLength(2);
    expect(
      applyFilters(items, { ...defaultFilters, due: "none" }, now, "UTC", names).map((a) => a.id),
    ).toEqual(["a_la_eigen"]);
  });
});

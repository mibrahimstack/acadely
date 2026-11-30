import { describe, expect, it } from "vitest";
import { addMonths, isoWeekday, monthGrid, startOfWeek, weekDays } from "./calendar";

describe("calendar grid", () => {
  it("starts weeks on Monday", () => {
    expect(isoWeekday("2026-11-30")).toBe(1); // Monday
    expect(isoWeekday("2026-12-06")).toBe(7); // Sunday
    expect(startOfWeek("2026-12-06")).toBe("2026-11-30");
    expect(weekDays("2026-12-02")).toHaveLength(7);
  });

  it("covers the whole month in full weeks", () => {
    const grid = monthGrid("2026-12-15");
    expect(grid[0]![0]).toBe("2026-11-30");
    expect(grid.flat()).toContain("2026-12-31");
    expect(grid.every((w) => w.length === 7)).toBe(true);
    expect(grid.at(-1)!.at(-1)).toBe("2027-01-03");
  });

  it("handles a February that fits exactly four weeks", () => {
    // Feb 2027 starts on a Monday and has 28 days.
    expect(monthGrid("2027-02-10")).toHaveLength(4);
  });

  it("clamps month arithmetic to month length and crosses years", () => {
    expect(addMonths("2026-01-31", 1)).toBe("2026-02-28");
    expect(addMonths("2026-12-15", 1)).toBe("2027-01-15");
    expect(addMonths("2026-01-15", -1)).toBe("2025-12-15");
  });
});

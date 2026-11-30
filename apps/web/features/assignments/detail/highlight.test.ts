import { describe, expect, it } from "vitest";
import { segmentText } from "./highlight";

describe("segmentText", () => {
  it("reassembles to the original text", () => {
    const text = "Write an essay of around 1500 words.";
    const start = text.indexOf("around");
    const segs = segmentText(text, [{ id: "a", start, end: start + "around 1500 words".length }]);
    expect(segs.map((s) => s.text).join("")).toBe(text);
    expect(segs.find((s) => s.ids.includes("a"))?.text).toBe("around 1500 words");
  });

  it("handles overlapping spans", () => {
    const segs = segmentText("abcdef", [
      { id: "x", start: 0, end: 4 },
      { id: "y", start: 2, end: 6 },
    ]);
    expect(segs).toEqual([
      { text: "ab", ids: ["x"] },
      { text: "cd", ids: ["x", "y"] },
      { text: "ef", ids: ["y"] },
    ]);
  });

  it("clamps out-of-range spans and ignores empty ones", () => {
    const segs = segmentText("abc", [
      { id: "x", start: -5, end: 1 },
      { id: "e", start: 2, end: 2 },
      { id: "z", start: 2, end: 99 },
    ]);
    expect(segs.map((s) => [s.text, s.ids])).toEqual([
      ["a", ["x"]],
      ["b", []],
      ["c", ["z"]],
    ]);
  });
});

import { describe, expect, it } from "vitest";
import { cleanFileName } from "./file-name";

const NUL = String.fromCharCode(0);
const NEWLINE = String.fromCharCode(10);
const BACKSLASH = String.fromCharCode(92);

describe("cleanFileName", () => {
  it("keeps only the last path segment", () => {
    expect(cleanFileName(["C:", "Users", "me", "rubric.pdf"].join(BACKSLASH))).toBe("rubric.pdf");
    expect(cleanFileName("../../etc/passwd")).toBe("passwd");
  });
  it("drops control characters and limits length", () => {
    expect(cleanFileName(`a${NUL}b${NEWLINE}c.pdf`)).toBe("abc.pdf");
    expect(cleanFileName("x".repeat(500))).toHaveLength(200);
  });
  it("never returns an empty name", () => {
    expect(cleanFileName("  ")).toBe("Untitled file");
    expect(cleanFileName("dir/")).toBe("Untitled file");
  });
});

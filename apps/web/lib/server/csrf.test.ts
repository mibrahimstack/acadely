import { describe, expect, it } from "vitest";
import { verifyCsrf } from "./csrf";

const base = {
  method: "POST",
  origin: "http://localhost:3000",
  appOrigin: "http://localhost:3000",
  headerToken: "tok",
  cookieToken: "tok",
};

describe("verifyCsrf", () => {
  it("accepts same-origin writes with matching double-submit tokens", () => {
    expect(verifyCsrf(base)).toBe(true);
  });
  it("rejects a cross-site origin", () => {
    expect(verifyCsrf({ ...base, origin: "https://evil.example" })).toBe(false);
  });
  it("rejects a missing origin on writes", () => {
    expect(verifyCsrf({ ...base, origin: null })).toBe(false);
  });
  it("rejects a missing or mismatched token", () => {
    expect(verifyCsrf({ ...base, headerToken: null })).toBe(false);
    expect(verifyCsrf({ ...base, cookieToken: undefined })).toBe(false);
    expect(verifyCsrf({ ...base, headerToken: "other" })).toBe(false);
  });
  it("doesn't apply to safe methods", () => {
    expect(verifyCsrf({ ...base, method: "GET", origin: null, headerToken: null })).toBe(true);
  });
});

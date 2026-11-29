import { describe, expect, it } from "vitest";
import { z } from "zod";
import { errorCodes, errorStatus, zodIssuesToDetails } from "./errors";

describe("errors", () => {
  it("maps every error code to an HTTP status", () => {
    for (const code of errorCodes) expect(errorStatus[code]).toBeGreaterThanOrEqual(400);
  });

  it("does not echo rejected input values in details", () => {
    const result = z.object({ status: z.enum(["a", "b"]) }).safeParse({ status: "SECRET" });
    expect(result.success).toBe(false);
    if (!result.success) {
      const details = zodIssuesToDetails(result.error);
      expect(details[0]?.path).toBe("status");
      expect(JSON.stringify(details)).not.toContain("SECRET");
    }
  });
});

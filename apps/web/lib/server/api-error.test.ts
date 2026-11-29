import { describe, expect, it } from "vitest";
import { z } from "zod";
import { apiError, validationError } from "./api-error";

describe("apiError", () => {
  it("returns the documented error shape and status", async () => {
    const res = apiError("NOT_FOUND", "Assignment not found.");
    expect(res.status).toBe(404);
    const body = await res.json();
    expect(body.error.code).toBe("NOT_FOUND");
    expect(body.error.requestId).toMatch(/^req_/);
  });

  it("maps zod errors to 400 with field paths", async () => {
    const parsed = z.object({ limit: z.number().max(100) }).safeParse({ limit: 500 });
    if (parsed.success) throw new Error("expected failure");
    const res = validationError(parsed.error);
    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.error.details[0].path).toBe("limit");
  });
});

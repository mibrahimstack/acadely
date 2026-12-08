import { describe, expect, it } from "vitest";
import { approvalDecisionSchema, taskStatusSchema } from "./agent";

describe("taskStatusSchema", () => {
  it("accepts the documented statuses", () => {
    expect(taskStatusSchema.parse({ status: "done" })).toEqual({ status: "done" });
  });
  it("rejects unknown statuses and extra fields", () => {
    expect(taskStatusSchema.safeParse({ status: "finished" }).success).toBe(false);
    expect(taskStatusSchema.safeParse({ status: "done", title: "x" }).success).toBe(false);
  });
});

describe("approvalDecisionSchema", () => {
  it("accepts approved and rejected only", () => {
    expect(approvalDecisionSchema.safeParse({ decision: "approved" }).success).toBe(true);
    expect(approvalDecisionSchema.safeParse({ decision: "rejected" }).success).toBe(true);
    expect(approvalDecisionSchema.safeParse({ decision: "maybe" }).success).toBe(false);
  });
});

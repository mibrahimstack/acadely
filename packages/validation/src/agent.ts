import { z } from "zod";

/** PATCH /api/tasks/:id (docs/api-reference.md). */
export const taskStatusSchema = z.strictObject({
  status: z.enum(["todo", "in_progress", "done", "skipped"]),
});

/** POST /api/approvals/:id (docs/api-reference.md). */
export const approvalDecisionSchema = z.strictObject({
  decision: z.enum(["approved", "rejected"]),
});

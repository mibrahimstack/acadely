import { decideApproval, getApproval, getExecution, recordAudit } from "@acadely/database";
import { approvalDecisionSchema } from "@acadely/validation";
import { ObjectId } from "mongodb";
import { guardApi } from "@/lib/server/api";
import { apiError, validationError } from "@/lib/server/api-error";
import { appDb } from "@/lib/server/db";
import { enqueueResume } from "@/lib/server/planning";
import { limits } from "@/lib/server/rate-limit";

/**
 * POST /api/approvals/:id { decision }: the student's answer to a paused planning run. The
 * run continues in the worker with that decision. 202. 404 when unknown or someone else's;
 * 409 when already decided differently. Repeating the same decision re-queues the resume
 * (same job id), which recovers a decision whose first enqueue failed.
 */
export async function POST(request: Request, ctx: RouteContext<"/api/approvals/[id]">) {
  const guard = await guardApi(request, { rateLimit: limits.plan });
  if (!guard.ok) return guard.response;
  const { id } = await ctx.params;
  if (!ObjectId.isValid(id)) return apiError("NOT_FOUND", "Approval request not found.");
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return apiError("VALIDATION_ERROR", "Body must be JSON.");
  }
  const parsed = approvalDecisionSchema.safeParse(body);
  if (!parsed.success) return validationError(parsed.error);
  const { decision } = parsed.data;
  const userId = guard.current.user._id;
  const db = await appDb();

  const decided = await decideApproval(db, userId, new ObjectId(id), decision);
  const approval = decided ?? (await getApproval(db, userId, new ObjectId(id)));
  if (!approval) return apiError("NOT_FOUND", "Approval request not found.");
  if (approval.status !== decision) {
    return apiError("CONFLICT", "This request was already answered.", [
      { path: "status", issue: approval.status },
    ]);
  }
  if (decided) {
    await recordAudit(db, {
      userId,
      action: `approval.${decision}`,
      actor: "student",
      relatedEntityId: approval.assignmentId,
      metadata: { executionId: approval.executionId.toHexString(), action: approval.action },
    });
  }
  // Resume only while the run is still waiting; a finished run needs nothing more.
  const execution = await getExecution(db, userId, approval.executionId);
  if (execution?.executionStatus === "interrupted") {
    try {
      await enqueueResume(approval);
    } catch {
      return apiError(
        "UPSTREAM_ERROR",
        "Your answer was saved, but the planning queue is unavailable. Try again shortly.",
        [{ path: "service", issue: "redis" }],
      );
    }
  }
  return Response.json({ approval: { id, status: approval.status } }, { status: 202 });
}

import { recordAudit, resolveConflict } from "@acadely/database";
import { resolveConflictSchema } from "@acadely/validation";
import { ObjectId } from "mongodb";
import { guardApi } from "@/lib/server/api";
import { apiError, validationError } from "@/lib/server/api-error";
import { appDb } from "@/lib/server/db";
import { limits } from "@/lib/server/rate-limit";

/**
 * POST /api/conflicts/:id/resolve {choice: "classroom"|"email"}: the student's decision.
 * 409 if it was already decided or Classroom's date changed since (reload to see the new one).
 */
export async function POST(request: Request, ctx: RouteContext<"/api/conflicts/[id]/resolve">) {
  const guard = await guardApi(request, { rateLimit: limits.general });
  if (!guard.ok) return guard.response;
  const { id } = await ctx.params;
  if (!ObjectId.isValid(id)) return apiError("NOT_FOUND", "Conflict not found.");
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return apiError("VALIDATION_ERROR", "Body must be JSON.");
  }
  const parsed = resolveConflictSchema.safeParse(body);
  if (!parsed.success) return validationError(parsed.error);

  const db = await appDb();
  const userId = guard.current.user._id;
  const res = await resolveConflict(db, userId, new ObjectId(id), parsed.data.choice);
  if (!res.ok) {
    if (res.reason === "not_found") return apiError("NOT_FOUND", "Conflict not found.");
    return apiError(
      "CONFLICT",
      res.reason === "stale"
        ? "Classroom's due date changed since this was found. Reload to see the current dates."
        : "This conflict was already resolved.",
    );
  }
  await recordAudit(db, {
    userId,
    action: "conflict.resolved",
    actor: "student",
    relatedEntityId: res.conflict.assignmentId,
    metadata: { conflictId: id, choice: parsed.data.choice },
  });
  return Response.json({
    conflict: { id, status: res.conflict.status, choice: parsed.data.choice },
  });
}

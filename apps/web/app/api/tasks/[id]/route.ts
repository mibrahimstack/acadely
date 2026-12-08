import { setTaskStatus } from "@acadely/database";
import { taskStatusSchema } from "@acadely/validation";
import { ObjectId } from "mongodb";
import { planTaskView } from "@/features/app/assignment-views";
import { guardApi } from "@/lib/server/api";
import { apiError, validationError } from "@/lib/server/api-error";
import { appDb } from "@/lib/server/db";
import { limits } from "@/lib/server/rate-limit";

/**
 * PATCH /api/tasks/:id { status }: the student's progress on a task. 404 when unknown or
 * owned by someone else (no existence leak).
 */
export async function PATCH(request: Request, ctx: RouteContext<"/api/tasks/[id]">) {
  const guard = await guardApi(request, { rateLimit: limits.general });
  if (!guard.ok) return guard.response;
  const { id } = await ctx.params;
  if (!ObjectId.isValid(id)) return apiError("NOT_FOUND", "Task not found.");
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return apiError("VALIDATION_ERROR", "Body must be JSON.");
  }
  const parsed = taskStatusSchema.safeParse(body);
  if (!parsed.success) return validationError(parsed.error);
  const task = await setTaskStatus(
    await appDb(),
    guard.current.user._id,
    new ObjectId(id),
    parsed.data.status,
  );
  if (!task) return apiError("NOT_FOUND", "Task not found.");
  return Response.json({ task: planTaskView(task) });
}

import { markNotificationRead } from "@acadely/database";
import { ObjectId } from "mongodb";
import { guardApi } from "@/lib/server/api";
import { apiError } from "@/lib/server/api-error";
import { appDb } from "@/lib/server/db";
import { limits } from "@/lib/server/rate-limit";

/** PATCH /api/notifications/:id/read: 204; 404 if it isn't this student's. */
export async function PATCH(request: Request, ctx: RouteContext<"/api/notifications/[id]/read">) {
  const guard = await guardApi(request, { rateLimit: limits.general });
  if (!guard.ok) return guard.response;
  const { id } = await ctx.params;
  if (!ObjectId.isValid(id)) return apiError("NOT_FOUND", "Notification not found.");
  if (!(await markNotificationRead(await appDb(), guard.current.user._id, new ObjectId(id))))
    return apiError("NOT_FOUND", "Notification not found.");
  return new Response(null, { status: 204 });
}

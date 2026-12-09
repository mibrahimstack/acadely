import { deleteConversation } from "@acadely/database";
import { ObjectId } from "mongodb";
import { guardApi } from "@/lib/server/api";
import { apiError } from "@/lib/server/api-error";
import { appDb } from "@/lib/server/db";

/** DELETE /api/assistant/conversations/:id: removes it and its messages. 204; 404 if not theirs. */
export async function DELETE(
  request: Request,
  ctx: RouteContext<"/api/assistant/conversations/[id]">,
) {
  const guard = await guardApi(request);
  if (!guard.ok) return guard.response;
  const { id } = await ctx.params;
  if (!ObjectId.isValid(id)) return apiError("NOT_FOUND", "Conversation not found.");
  const db = await appDb();
  if (!(await deleteConversation(db, guard.current.user._id, new ObjectId(id))))
    return apiError("NOT_FOUND", "Conversation not found.");
  return new Response(null, { status: 204 });
}

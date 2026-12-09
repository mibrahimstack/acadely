import { deleteDocument, recordAudit } from "@acadely/database";
import { ObjectId } from "mongodb";
import { guardApi } from "@/lib/server/api";
import { apiError } from "@/lib/server/api-error";
import { appDb } from "@/lib/server/db";
import { requestIndexing } from "@/lib/server/indexing";

/**
 * DELETE /api/documents/:id: remove a file the student shared (its extracted text goes with
 * it). Earlier analyses keep the quotes they stored. 204; 404 if unknown or not theirs.
 */
export async function DELETE(request: Request, ctx: RouteContext<"/api/documents/[id]">) {
  const guard = await guardApi(request);
  if (!guard.ok) return guard.response;
  const { id } = await ctx.params;
  if (!ObjectId.isValid(id)) return apiError("NOT_FOUND", "File not found.");
  const db = await appDb();
  const userId = guard.current.user._id;
  if (!(await deleteDocument(db, userId, new ObjectId(id)))) {
    return apiError("NOT_FOUND", "File not found.");
  }
  await recordAudit(db, {
    userId,
    action: "document.deleted",
    actor: "student",
    relatedEntityId: new ObjectId(id),
  });
  // Its passages leave the assistant's index too.
  await requestIndexing(userId);
  return new Response(null, { status: 204 });
}

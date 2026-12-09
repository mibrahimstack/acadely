import { deleteGmailData, recordAudit } from "@acadely/database";
import { guardApi } from "@/lib/server/api";
import { appDb } from "@/lib/server/db";
import { limits } from "@/lib/server/rate-limit";

/**
 * DELETE /api/gmail/data: turns Gmail checks off and deletes every stored email record,
 * claim, email conflict and deadline chosen from an email. Google's grant stays until the
 * student disconnects Google (or revokes it in their Google account).
 */
export async function DELETE(request: Request) {
  const guard = await guardApi(request, { rateLimit: limits.general });
  if (!guard.ok) return guard.response;
  const db = await appDb();
  const userId = guard.current.user._id;
  const deleted = await deleteGmailData(db, userId);
  await recordAudit(db, {
    userId,
    action: "gmail.data_deleted",
    actor: "student",
    metadata: deleted,
  });
  return Response.json({ deleted });
}

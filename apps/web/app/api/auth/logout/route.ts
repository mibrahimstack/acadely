import { deleteSession, recordAudit } from "@acadely/database";
import { cookies } from "next/headers";
import { guardApi } from "@/lib/server/api";
import { CSRF_COOKIE, SESSION_COOKIE } from "@/lib/server/cookies";
import { appDb } from "@/lib/server/db";

/** POST /api/auth/logout — ends this browser's session. */
export async function POST(request: Request) {
  const guard = await guardApi(request);
  if (!guard.ok) return guard.response;
  const jar = await cookies();
  const token = jar.get(SESSION_COOKIE)?.value;
  const db = await appDb();
  if (token) await deleteSession(db, token);
  await recordAudit(db, {
    userId: guard.current.user._id,
    action: "auth.signed_out",
    actor: "student",
  });
  jar.delete(SESSION_COOKIE);
  jar.delete(CSRF_COOKIE);
  return new Response(null, { status: 204 });
}

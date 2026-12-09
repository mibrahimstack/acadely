import { markAllNotificationsRead } from "@acadely/database";
import { guardApi } from "@/lib/server/api";
import { appDb } from "@/lib/server/db";
import { limits } from "@/lib/server/rate-limit";

/** POST /api/notifications/read-all: `{ marked }`, the number newly marked read. */
export async function POST(request: Request) {
  const guard = await guardApi(request, { rateLimit: limits.general });
  if (!guard.ok) return guard.response;
  const marked = await markAllNotificationsRead(await appDb(), guard.current.user._id);
  return Response.json({ marked });
}

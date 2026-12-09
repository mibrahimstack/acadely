import { countUnreadNotifications, listNotifications } from "@acadely/database";
import { guardApi } from "@/lib/server/api";
import { appDb } from "@/lib/server/db";
import { notificationView } from "@/lib/server/views";

/** GET /api/notifications (`?unread=true`): the newest 50, plus the unread count. */
export async function GET(request: Request) {
  const guard = await guardApi(request);
  if (!guard.ok) return guard.response;
  const userId = guard.current.user._id;
  const unreadOnly = new URL(request.url).searchParams.get("unread") === "true";
  const db = await appDb();
  const [items, unread] = await Promise.all([
    listNotifications(db, userId, { unreadOnly }),
    countUnreadNotifications(db, userId),
  ]);
  return Response.json(
    { notifications: items.map(notificationView), unread },
    { headers: { "Cache-Control": "no-store" } },
  );
}

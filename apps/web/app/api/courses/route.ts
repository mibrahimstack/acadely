import { listCourses } from "@acadely/database";
import { guardApi } from "@/lib/server/api";
import { appDb } from "@/lib/server/db";
import { courseView } from "@/lib/server/views";

/** GET /api/courses — the student's synced courses (removed ones flagged, never deleted). */
export async function GET(request: Request) {
  const guard = await guardApi(request);
  if (!guard.ok) return guard.response;
  const courses = await listCourses(await appDb(), guard.current.user._id);
  return Response.json(
    { items: courses.map(courseView), nextCursor: null },
    { headers: { "Cache-Control": "no-store" } },
  );
}

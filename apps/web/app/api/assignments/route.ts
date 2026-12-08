import { listAssignments, planProgressByAssignment } from "@acadely/database";
import { assignmentSummary } from "@/features/app/assignment-views";
import { guardApi } from "@/lib/server/api";
import { appDb } from "@/lib/server/db";

/** GET /api/assignments: the student's synced coursework (removed items flagged, never deleted). */
export async function GET(request: Request) {
  const guard = await guardApi(request);
  if (!guard.ok) return guard.response;
  const db = await appDb();
  const userId = guard.current.user._id;
  const docs = await listAssignments(db, userId);
  const progress = await planProgressByAssignment(
    db,
    userId,
    docs.map((d) => d._id),
  );
  return Response.json(
    {
      items: docs.map((d) => assignmentSummary(d, progress.get(d._id.toHexString()))),
      nextCursor: null,
    },
    { headers: { "Cache-Control": "no-store" } },
  );
}

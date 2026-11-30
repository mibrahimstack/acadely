import { listAssignments } from "@acadely/database";
import { assignmentSummary } from "@/features/app/assignment-views";
import { guardApi } from "@/lib/server/api";
import { appDb } from "@/lib/server/db";

/** GET /api/assignments: the student's synced coursework (removed items flagged, never deleted). */
export async function GET(request: Request) {
  const guard = await guardApi(request);
  if (!guard.ok) return guard.response;
  const docs = await listAssignments(await appDb(), guard.current.user._id);
  return Response.json(
    { items: docs.map(assignmentSummary), nextCursor: null },
    { headers: { "Cache-Control": "no-store" } },
  );
}

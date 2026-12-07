import { getAssignmentAnalysis, listAssignmentDocuments } from "@acadely/database";
import { analysisRunView, analysisView, readableUploadIds } from "@/features/app/assignment-views";
import { guardApi } from "@/lib/server/api";
import { ownAssignment } from "@/lib/server/assignment-route";
import { appDb } from "@/lib/server/db";

/**
 * GET /api/assignments/:id/analysis: the latest run's status (the UI polls this) and the
 * latest completed analysis, or null when the assignment hasn't been analyzed.
 */
export async function GET(request: Request, ctx: RouteContext<"/api/assignments/[id]/analysis">) {
  const guard = await guardApi(request);
  if (!guard.ok) return guard.response;
  const db = await appDb();
  const found = await ownAssignment(db, guard.current, (await ctx.params).id);
  if (!found.ok) return found.response;
  const [{ latestRun, completed }, documents] = await Promise.all([
    getAssignmentAnalysis(db, guard.current.user._id, found.assignment._id),
    listAssignmentDocuments(db, guard.current.user._id, found.assignment._id),
  ]);
  return Response.json(
    {
      run: analysisRunView(latestRun),
      analysis: completed
        ? analysisView(completed, found.assignment, readableUploadIds(documents))
        : null,
      verificationStatus: found.assignment.verificationStatus,
    },
    { headers: { "Cache-Control": "no-store" } },
  );
}

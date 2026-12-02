import { analysisRunView } from "@/features/app/assignment-views";
import { requestAnalysis } from "@/lib/server/analysis";
import { guardApi } from "@/lib/server/api";
import { apiError } from "@/lib/server/api-error";
import { ownAssignment } from "@/lib/server/assignment-route";
import { appDb } from "@/lib/server/db";
import { limits } from "@/lib/server/rate-limit";

/**
 * POST /api/assignments/:id/analyze: queue an analysis of the assignment's current version.
 * 202 { run }. Idempotent: while a run is queued or running, the same run is returned.
 */
export async function POST(request: Request, ctx: RouteContext<"/api/assignments/[id]/analyze">) {
  const guard = await guardApi(request, { rateLimit: limits.analyze });
  if (!guard.ok) return guard.response;
  const db = await appDb();
  const found = await ownAssignment(db, guard.current, (await ctx.params).id);
  if (!found.ok) return found.response;
  try {
    const { run, created } = await requestAnalysis(db, found.assignment);
    return Response.json({ run: analysisRunView(run), created }, { status: 202 });
  } catch {
    return apiError("UPSTREAM_ERROR", "The analysis queue is unavailable. Try again shortly.", [
      { path: "service", issue: "redis" },
    ]);
  }
}

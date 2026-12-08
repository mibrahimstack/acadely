import { getAssignmentAnalysis, getAssignmentPlan } from "@acadely/database";
import { planIsStale, planRunView, planTaskView } from "@/features/app/assignment-views";
import { guardApi } from "@/lib/server/api";
import { apiError } from "@/lib/server/api-error";
import { ownAssignment } from "@/lib/server/assignment-route";
import { appDb } from "@/lib/server/db";
import { requestPlan } from "@/lib/server/planning";
import { limits } from "@/lib/server/rate-limit";

/**
 * GET /api/assignments/:id/plan: the current tasks, the latest planning run (the UI polls
 * this) with its approval request, and whether the plan predates the latest analysis.
 */
export async function GET(request: Request, ctx: RouteContext<"/api/assignments/[id]/plan">) {
  const guard = await guardApi(request);
  if (!guard.ok) return guard.response;
  const db = await appDb();
  const found = await ownAssignment(db, guard.current, (await ctx.params).id);
  if (!found.ok) return found.response;
  const userId = guard.current.user._id;
  const [plan, { completed }] = await Promise.all([
    getAssignmentPlan(db, userId, found.assignment._id),
    getAssignmentAnalysis(db, userId, found.assignment._id),
  ]);
  return Response.json(
    {
      tasks: plan.tasks.map(planTaskView),
      run: planRunView(plan.execution, plan.approval),
      stale: planIsStale(plan, completed ? completed.run._id.toHexString() : null),
    },
    { headers: { "Cache-Control": "no-store" } },
  );
}

/**
 * POST /api/assignments/:id/plan: queue a plan built from the latest analysis's verified
 * requirements. 202 { run, created }. 409 when there is no analysis or nothing verified.
 * Idempotent: while a run is active, that run is returned.
 */
export async function POST(request: Request, ctx: RouteContext<"/api/assignments/[id]/plan">) {
  const guard = await guardApi(request, { rateLimit: limits.plan });
  if (!guard.ok) return guard.response;
  const db = await appDb();
  const found = await ownAssignment(db, guard.current, (await ctx.params).id);
  if (!found.ok) return found.response;
  let result;
  try {
    result = await requestPlan(db, found.assignment);
  } catch {
    return apiError("UPSTREAM_ERROR", "The planning queue is unavailable. Try again shortly.", [
      { path: "service", issue: "redis" },
    ]);
  }
  if (!result.ok) {
    return apiError(
      "CONFLICT",
      result.reason === "analysis_required"
        ? "Analyze the assignment first. A plan is built only from verified requirements."
        : "The latest analysis has no verified requirements, so there is nothing to plan from.",
      [{ path: "analysis", issue: result.reason }],
    );
  }
  return Response.json(
    { run: planRunView(result.execution, null), created: result.created },
    { status: 202 },
  );
}

import {
  getAssignment,
  getAssignmentAnalysis,
  getAssignmentPlan,
  listAssignmentDocuments,
} from "@acadely/database";
import { ObjectId } from "mongodb";
import { assignmentDetail } from "@/features/app/assignment-views";
import { guardApi } from "@/lib/server/api";
import { apiError } from "@/lib/server/api-error";
import { appDb } from "@/lib/server/db";

/** GET /api/assignments/:id. 404 when unknown or owned by someone else (no existence leak). */
export async function GET(request: Request, ctx: RouteContext<"/api/assignments/[id]">) {
  const guard = await guardApi(request);
  if (!guard.ok) return guard.response;
  const { id } = await ctx.params;
  if (!ObjectId.isValid(id)) return apiError("NOT_FOUND", "Assignment not found.");
  const doc = await getAssignment(await appDb(), guard.current.user._id, new ObjectId(id));
  if (!doc) return apiError("NOT_FOUND", "Assignment not found.");
  const db = await appDb();
  const [documents, analysis, plan] = await Promise.all([
    listAssignmentDocuments(db, guard.current.user._id, doc._id),
    getAssignmentAnalysis(db, guard.current.user._id, doc._id),
    getAssignmentPlan(db, guard.current.user._id, doc._id),
  ]);
  return Response.json(assignmentDetail(doc, { documents, analysis, plan }), {
    headers: { "Cache-Control": "no-store" },
  });
}

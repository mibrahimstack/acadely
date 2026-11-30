import { getAssignment, listAssignmentVersions } from "@acadely/database";
import { ObjectId } from "mongodb";
import { guardApi } from "@/lib/server/api";
import { apiError } from "@/lib/server/api-error";
import { appDb } from "@/lib/server/db";

/** GET /api/assignments/:id/versions: source versions with field-level diffs, newest first. */
export async function GET(request: Request, ctx: RouteContext<"/api/assignments/[id]/versions">) {
  const guard = await guardApi(request);
  if (!guard.ok) return guard.response;
  const { id } = await ctx.params;
  if (!ObjectId.isValid(id)) return apiError("NOT_FOUND", "Assignment not found.");
  const db = await appDb();
  const userId = guard.current.user._id;
  const assignmentId = new ObjectId(id);
  if (!(await getAssignment(db, userId, assignmentId)))
    return apiError("NOT_FOUND", "Assignment not found.");
  const versions = await listAssignmentVersions(db, userId, assignmentId);
  return Response.json(
    {
      items: versions.map((v) => ({
        version: v.version,
        contentHash: v.contentHash,
        retrievedAt: v.retrievedAt.toISOString(),
        providerUpdatedAt: v.providerUpdatedAt,
        diff: v.diff,
      })),
    },
    { headers: { "Cache-Control": "no-store" } },
  );
}

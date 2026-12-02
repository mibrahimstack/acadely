import "server-only";
import { getAssignment, type AssignmentDoc } from "@acadely/database";
import { ObjectId, type Db } from "mongodb";
import { apiError } from "./api-error";
import type { CurrentUser } from "./session";

/**
 * Loads the student's own assignment for a route. Unknown ids and other students'
 * assignments both answer 404, so existence never leaks.
 */
export async function ownAssignment(
  db: Db,
  current: CurrentUser,
  id: string,
): Promise<{ ok: true; assignment: AssignmentDoc } | { ok: false; response: Response }> {
  const notFound = { ok: false as const, response: apiError("NOT_FOUND", "Assignment not found.") };
  if (!ObjectId.isValid(id)) return notFound;
  const assignment = await getAssignment(db, current.user._id, new ObjectId(id));
  return assignment ? { ok: true, assignment } : notFound;
}

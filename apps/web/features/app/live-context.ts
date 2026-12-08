import "server-only";
import {
  latestSyncRun,
  listAssignments,
  listAudit,
  listCourses,
  planProgressByAssignment,
} from "@acadely/database";
import {
  activityEntries,
  assignmentDetail,
  assignmentSummary,
  courseSummary,
} from "./assignment-views";
import { connection } from "next/server";
import { cache } from "react";
import { appDb } from "@/lib/server/db";
import { requireUser } from "@/lib/server/session";
import { getStudentTimeZone } from "@/lib/server/student-timezone";
import { connectionView, courseView, syncRunView } from "@/lib/server/views";

/**
 * Per-request context for the signed-in workspace. Redirects to /signin without a valid
 * session. Must run inside a <Suspense> boundary (reads cookies and the clock).
 */
export const getLiveContext = cache(async () => {
  await connection();
  const { user, account } = await requireUser();
  // A zone saved in Settings wins; otherwise the browser-detected cookie; otherwise UTC.
  const cookieZone = await getStudentTimeZone();
  return {
    user,
    connection: connectionView(account),
    now: new Date().toISOString(),
    timezone: user.timezone ?? cookieZone.timezone,
    timezoneKnown: user.timezone !== null || cookieZone.known,
  };
});

export const getCoursesAndSync = cache(async () => {
  const { user } = await getLiveContext();
  const db = await appDb();
  const [courses, run] = await Promise.all([
    listCourses(db, user._id),
    latestSyncRun(db, user._id),
  ]);
  return { courses: courses.map(courseView), courseDocs: courses, lastSync: syncRunView(run) };
});

/** Assignments and courses in the shapes the shared assignment components render. */
export const getAssignmentsData = cache(async () => {
  const { user } = await getLiveContext();
  const db = await appDb();
  const [docs, { courseDocs }] = await Promise.all([
    listAssignments(db, user._id),
    getCoursesAndSync(),
  ]);
  const progress = await planProgressByAssignment(
    db,
    user._id,
    docs.map((d) => d._id),
  );
  const progressOf = (d: (typeof docs)[number]) => progress.get(d._id.toHexString());
  // Only courses that have assignments, plus any active ones, appear in course filters.
  const withWork = new Set(docs.map((d) => d.courseId.toHexString()));
  return {
    docs,
    summaries: docs.map((d) => assignmentSummary(d, progressOf(d))),
    // Lists and the dashboard need plan progress, not the tasks themselves.
    details: docs.map((d) => ({
      ...assignmentDetail(d),
      taskProgress: progressOf(d) ?? { done: 0, total: 0 },
    })),
    courses: courseDocs
      .filter((c) => withWork.has(c._id.toHexString()) || c.sourceStatus === "available")
      .map(courseSummary),
  };
});

/** Recent activity with assignment titles resolved. */
export const getActivity = cache(async (limit = 20) => {
  const { user, now, timezone } = await getLiveContext();
  const [{ docs }, log] = await Promise.all([
    getAssignmentsData(),
    listAudit(await appDb(), user._id, limit),
  ]);
  const titles = new Map(docs.map((d) => [d._id.toHexString(), d.title]));
  return activityEntries(log, titles, new Date(now), timezone);
});

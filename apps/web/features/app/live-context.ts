import "server-only";
import { latestSyncRun, listCourses } from "@acadely/database";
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
  return { courses: courses.map(courseView), lastSync: syncRunView(run) };
});

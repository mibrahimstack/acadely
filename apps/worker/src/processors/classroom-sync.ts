import {
  finishSyncRun,
  getGoogleAccountCredentials,
  latestSyncRun,
  listCourses,
  markAccountStatus,
  markAssignmentsOfCoursesUnavailable,
  recordAudit,
  startSyncRun,
  syncCourseAssignments,
  syncCourseListing,
  syncCoursePosts,
  updateAccessToken,
  type AssignmentEvent,
  type SyncCounts,
} from "@acadely/database";
import {
  classroomCapabilities,
  GoogleApiError,
  normalizeAnnouncement,
  normalizeCourse,
  normalizeCourseWork,
  normalizeCourseWorkMaterial,
  submissionStatus,
  type ClassroomAnnouncement,
  type ClassroomCourse,
  type ClassroomCourseWork,
  type ClassroomCourseWorkMaterial,
  type ClassroomSubmission,
} from "@acadely/google";
import type { ClassroomSyncJob } from "@acadely/queue";
import { decrypt, encrypt, type Keyring } from "@acadely/security";
import { ObjectId, type Db } from "mongodb";

/** Refresh the access token if it expires within this margin. */
const REFRESH_MARGIN_MS = 2 * 60_000;
/** Courses fetched in parallel (each = 2 Classroom calls). Kept low to stay well inside quotas. */
const COURSE_CONCURRENCY = 3;

export interface ClassroomSyncDeps {
  db: Db;
  keyring: Keyring;
  refreshAccessToken: (
    refreshToken: string,
  ) => Promise<{ accessToken: string; expiresAt: Date | null; grantedScopes: string[] }>;
  listCourses: (accessToken: string) => Promise<ClassroomCourse[]>;
  listCourseWork: (accessToken: string, courseId: string) => Promise<ClassroomCourseWork[]>;
  listMySubmissions: (accessToken: string, courseId: string) => Promise<ClassroomSubmission[]>;
  listCourseWorkMaterials: (
    accessToken: string,
    courseId: string,
  ) => Promise<ClassroomCourseWorkMaterial[]>;
  listAnnouncements: (accessToken: string, courseId: string) => Promise<ClassroomAnnouncement[]>;
  now?: () => Date;
}

export type ClassroomSyncOutcome =
  | {
      status: "succeeded" | "partial";
      counts: SyncCounts;
      courseErrors: { providerCourseId: string; category: string }[];
    }
  | { status: "skipped"; reason: "no_account" | "not_active" }
  /** Needs the student (reconnect / grant access); retrying won't help. */
  | { status: "failed_permanent"; category: string }
  /** Temporary (network, rate limit, outage); the queue should retry the whole (idempotent) job. */
  | { status: "failed_retryable"; category: string };

/** Runs `fn` over items with at most `limit` in flight. */
async function mapLimit<T, R>(
  items: T[],
  limit: number,
  fn: (item: T) => Promise<R>,
): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let next = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) {
      const i = next++;
      out[i] = await fn(items[i] as T);
    }
  });
  await Promise.all(workers);
  return out;
}

/**
 * Syncs one student's Google Classroom: course list, then each available course's coursework
 * and the student's own submissions. Deterministic code only (no LLM).
 * One course failing doesn't stop the others; the run is then "partial".
 */
export async function runClassroomSync(
  job: ClassroomSyncJob,
  deps: ClassroomSyncDeps,
): Promise<ClassroomSyncOutcome> {
  const now = deps.now ?? (() => new Date());
  const { db } = deps;
  const userId = new ObjectId(job.userId);
  const account = await getGoogleAccountCredentials(db, userId);
  if (!account) return { status: "skipped", reason: "no_account" };
  if (account.connectionStatus === "revoked" || account.connectionStatus === "needs_reauth") {
    return { status: "skipped", reason: "not_active" };
  }

  // Before this run starts: has a full Classroom sync ever succeeded? (Controls audit detail.)
  const previous = await latestSyncRun(db, userId);
  const hadFullSync =
    previous?.scope === "classroom" &&
    (previous.status === "succeeded" || previous.status === "partial");
  const runId = await startSyncRun(
    db,
    { userId, connectedAccountId: account._id, scope: "classroom", trigger: job.trigger },
    now(),
  );

  let accessToken = "";
  const refresh = async (): Promise<string> => {
    if (!account.encryptedRefreshToken)
      throw new GoogleApiError("invalid_grant", "No refresh token stored");
    const fresh = await deps.refreshAccessToken(
      decrypt(account.encryptedRefreshToken, deps.keyring),
    );
    await updateAccessToken(
      db,
      userId,
      account._id,
      encrypt(fresh.accessToken, deps.keyring),
      fresh.expiresAt,
      fresh.grantedScopes,
      now(),
    );
    accessToken = fresh.accessToken;
    return accessToken;
  };
  /** Calls Google; on a 401 (token revoked before expiry) refreshes once and retries. */
  const withToken = async <T>(call: (token: string) => Promise<T>): Promise<T> => {
    try {
      return await call(accessToken);
    } catch (err) {
      if (!(err instanceof GoogleApiError && err.category === "unauthenticated")) throw err;
      return call(await refresh());
    }
  };

  try {
    const stored = account.encryptedAccessToken;
    const valid =
      stored !== null &&
      account.expiresAt !== null &&
      account.expiresAt.getTime() - now().getTime() >= REFRESH_MARGIN_MS;
    accessToken = valid && stored ? decrypt(stored, deps.keyring) : await refresh();

    // 1. Course list (a failure here fails the run: nothing else can be trusted).
    const courseListing = await withToken((t) => deps.listCourses(t));
    const courseCounts = await syncCourseListing(
      db,
      userId,
      account._id,
      courseListing.map(normalizeCourse),
      now(),
    );
    const counts = {
      courses: courseListing.length,
      coursesCreated: courseCounts.created,
      coursesUnavailable: courseCounts.unavailable,
      assignmentsCreated: 0,
      assignmentsUpdated: 0,
      assignmentsUnchanged: 0,
      assignmentsRemoved: 0,
      assignmentsRestored: 0,
      deadlineChanges: 0,
      postsCreated: 0,
      postsUpdated: 0,
      postsRemoved: 0,
    };

    const storedCourses = await listCourses(db, userId);
    counts.assignmentsRemoved += await markAssignmentsOfCoursesUnavailable(
      db,
      userId,
      storedCourses.filter((c) => c.sourceStatus === "unavailable").map((c) => c._id),
      now(),
    );

    // 2. Coursework and course posts, each only if the student granted it (counting Google's
    // alias names). A course's posts are synced after its coursework, in the same try block.
    const courseErrors: { providerCourseId: string; category: string }[] = [];
    const events: AssignmentEvent[] = [];
    let retryable: GoogleApiError | null = null;
    const caps = classroomCapabilities(account.grantedScopes);
    const connectedAccountId = account._id;
    if (caps.coursework || caps.materials || caps.announcements) {
      const available = storedCourses.filter((c) => c.sourceStatus === "available");
      await mapLimit(available, COURSE_CONCURRENCY, async (course) => {
        try {
          if (caps.coursework) await syncCoursework(course);
          for (const kind of ["material", "announcement"] as const) {
            if (!(kind === "material" ? caps.materials : caps.announcements)) continue;
            const listing =
              kind === "material"
                ? (
                    await withToken((t) => deps.listCourseWorkMaterials(t, course.providerCourseId))
                  ).map(normalizeCourseWorkMaterial)
                : (await withToken((t) => deps.listAnnouncements(t, course.providerCourseId))).map(
                    normalizeAnnouncement,
                  );
            const r = await syncCoursePosts(
              db,
              { userId, connectedAccountId, courseId: course._id, kind, listing },
              now(),
            );
            counts.postsCreated += r.created;
            counts.postsUpdated += r.updated;
            counts.postsRemoved += r.removed;
          }
        } catch (err) {
          if (!(err instanceof GoogleApiError)) throw err;
          // A revoked grant affects every course: stop and handle it at the account level.
          if (err.category === "invalid_grant") throw err;
          if (err.retryable) retryable ??= err;
          // Nothing is marked removed for a course whose listing failed.
          courseErrors.push({ providerCourseId: course.providerCourseId, category: err.category });
        }
      });
    }

    async function syncCoursework(course: (typeof storedCourses)[number]) {
      const [work, subs] = await Promise.all([
        withToken((t) => deps.listCourseWork(t, course.providerCourseId)),
        withToken((t) => deps.listMySubmissions(t, course.providerCourseId)),
      ]);
      const r = await syncCourseAssignments(
        db,
        {
          userId,
          connectedAccountId,
          courseId: course._id,
          providerCourseId: course.providerCourseId,
          listing: work.map(normalizeCourseWork),
          submissions: subs.map((s) => ({
            providerAssignmentId: s.courseWorkId,
            status: submissionStatus(s.state),
            snapshot: {
              state: s.state ?? null,
              late: s.late === true,
              assignedGrade: typeof s.assignedGrade === "number" ? s.assignedGrade : null,
              updateTime: s.updateTime ?? null,
              url: s.alternateLink ?? null,
            },
          })),
        },
        now(),
      );
      counts.assignmentsCreated += r.created;
      counts.assignmentsUpdated += r.updated;
      counts.assignmentsUnchanged += r.unchanged;
      counts.assignmentsRemoved += r.removed;
      counts.assignmentsRestored += r.restored;
      counts.deadlineChanges += r.events.filter((e) => e.type === "deadline_changed").length;
      events.push(...r.events);
    }

    if (retryable) {
      // Partial work is already saved; the whole (idempotent) job will be retried.
      await finishSyncRun(
        db,
        userId,
        runId,
        { status: "failed", errorCategory: (retryable as GoogleApiError).category, counts },
        now(),
      );
      return { status: "failed_retryable", category: (retryable as GoogleApiError).category };
    }

    const status = courseErrors.length ? "partial" : "succeeded";
    await finishSyncRun(db, userId, runId, { status, counts, courseErrors }, now());
    await recordAudit(
      db,
      {
        userId,
        action: `sync.classroom.${status === "partial" ? "partial" : "completed"}`,
        actor: "system",
        relatedEntityId: runId,
        metadata: { ...counts, coursesFailed: courseErrors.length },
      },
      now(),
    );
    // Individual events for changes a student cares about. On the very first sync every item is
    // "new", so detections are summarized in the counts instead of logged one by one.
    for (const e of events) {
      if (e.type === "detected" && !hadFullSync) continue;
      if (
        e.type === "updated" &&
        events.some((x) => x.type === "deadline_changed" && x.assignmentId.equals(e.assignmentId))
      )
        continue;
      await recordAudit(
        db,
        {
          userId,
          action: `assignment.${e.type}`,
          actor: "system",
          relatedEntityId: e.assignmentId,
          metadata: auditMetadata(e),
        },
        now(),
      );
    }
    return { status, counts, courseErrors };
  } catch (err) {
    if (!(err instanceof GoogleApiError)) {
      await finishSyncRun(
        db,
        userId,
        runId,
        { status: "failed", errorCategory: "internal" },
        now(),
      );
      throw err;
    }
    await finishSyncRun(
      db,
      userId,
      runId,
      { status: "failed", errorCategory: err.category },
      now(),
    );
    if (err.retryable) return { status: "failed_retryable", category: err.category };
    // Permanent: record why on the account so the UI can show the fix.
    const accountStatus =
      err.category === "invalid_grant" || err.category === "unauthenticated"
        ? "needs_reauth"
        : "error";
    await markAccountStatus(db, userId, account._id, accountStatus, err.category, now());
    await recordAudit(
      db,
      {
        userId,
        action: "sync.classroom.failed",
        actor: "system",
        relatedEntityId: runId,
        metadata: { category: err.category },
      },
      now(),
    );
    return { status: "failed_permanent", category: err.category };
  }
}

/** Audit metadata: field names and dates only, never assignment text (docs/security.md §8). */
function auditMetadata(e: AssignmentEvent): Record<string, string | number | boolean | null> {
  switch (e.type) {
    case "updated":
      return { version: e.version, fields: e.fields.join(",") };
    case "deadline_changed":
      return {
        version: e.version,
        before: e.before ? (e.before.instant ?? e.before.date) : null,
        after: e.after ? (e.after.instant ?? e.after.date) : null,
      };
    default:
      return {};
  }
}

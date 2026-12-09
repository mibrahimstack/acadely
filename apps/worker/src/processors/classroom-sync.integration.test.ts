import {
  closeMongo,
  ensureDatabase,
  findOrCreateUserForGoogle,
  getDb,
  getGoogleAccount,
  getGoogleAccountCredentials,
  latestSyncRun,
  listAssignments,
  listAudit,
  listCoursePosts,
  listCourses,
  upsertGoogleAccount,
} from "@acadely/database";
import {
  GoogleApiError,
  type ClassroomCourse,
  type ClassroomCourseWork,
  type ClassroomAnnouncement,
  type ClassroomCourseWorkMaterial,
  type ClassroomSubmission,
} from "@acadely/google";
import { decrypt, encrypt, generateKeyEntry, parseKeyring } from "@acadely/security";
import { ObjectId, type Db } from "mongodb";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { runClassroomSync, type ClassroomSyncDeps } from "./classroom-sync";

/** Real MongoDB (MONGODB_INTEGRATION=1) with a fake Google. */
const enabled = process.env.MONGODB_INTEGRATION === "1";
const keyring = parseKeyring(generateKeyEntry("v1"));
const NOW = new Date("2026-12-01T10:00:00Z");
const P = "https://www.googleapis.com/auth/";
const COURSES_ONLY = [`${P}classroom.courses.readonly`];
const WITH_COURSEWORK = [...COURSES_ONLY, `${P}classroom.student-submissions.me.readonly`]; // Google's alias, as seen live
const WITH_POSTS = [
  ...WITH_COURSEWORK,
  `${P}classroom.courseworkmaterials.readonly`,
  `${P}classroom.announcements.readonly`,
];

describe.skipIf(!enabled)("Classroom sync (real MongoDB, fake Google)", () => {
  let db: Db;
  let seq = 0;
  beforeAll(async () => {
    db = await getDb(
      process.env.MONGODB_URI ?? "mongodb://localhost:27017",
      `acadely_sync_test_${Date.now()}`,
    );
    await ensureDatabase(db);
  });
  afterAll(async () => {
    await db.dropDatabase();
    await closeMongo();
  });

  async function student(opts: { expiresInMs?: number; scopes?: string[] } = {}) {
    seq += 1;
    const { user } = await findOrCreateUserForGoogle(db, {
      sub: `s-${seq}`,
      email: `s${seq}@uni.edu`,
      name: null,
      picture: null,
    });
    await upsertGoogleAccount(db, {
      userId: user._id,
      sub: `s-${seq}`,
      email: `s${seq}@uni.edu`,
      hostedDomain: null,
      accessToken: encrypt("old-access", keyring),
      refreshToken: encrypt("refresh-1", keyring),
      expiresAt: new Date(NOW.getTime() + (opts.expiresInMs ?? 3600_000)),
      grantedScopes: opts.scopes ?? WITH_COURSEWORK,
    });
    return user._id.toHexString();
  }

  const courses: ClassroomCourse[] = [
    { id: "c1", name: "CS 301", courseState: "ACTIVE" },
    { id: "c2", name: "MATH 214", courseState: "ACTIVE" },
  ];
  const work = (
    courseId: string,
    id: string,
    over: Partial<ClassroomCourseWork> = {},
  ): ClassroomCourseWork => ({
    id,
    courseId,
    title: `${courseId}/${id}`,
    description: "Do it.",
    state: "PUBLISHED",
    workType: "ASSIGNMENT",
    dueDate: { year: 2026, month: 12, day: 10 },
    dueTime: { hours: 23, minutes: 59 },
    ...over,
  });
  const courseWork: Record<string, ClassroomCourseWork[]> = {
    c1: [work("c1", "w1"), work("c1", "w2")],
    c2: [work("c2", "w3")],
  };
  const submissions: Record<string, ClassroomSubmission[]> = {
    c1: [{ id: "s1", courseId: "c1", courseWorkId: "w1", state: "TURNED_IN" }],
    c2: [],
  };

  const materials: Record<string, ClassroomCourseWorkMaterial[]> = {
    c1: [{ id: "m1", courseId: "c1", title: "Lab handout", description: "Bring a laptop." }],
  };
  const announcements: Record<string, ClassroomAnnouncement[]> = {
    c2: [{ id: "a1", courseId: "c2", text: "Quiz moved to Friday." }],
  };

  function deps(overrides: Partial<ClassroomSyncDeps> = {}): ClassroomSyncDeps {
    return {
      db,
      keyring,
      now: () => NOW,
      refreshAccessToken: vi.fn(async () => ({
        accessToken: "new-access",
        expiresAt: new Date(NOW.getTime() + 3600_000),
        grantedScopes: [],
      })),
      listCourses: vi.fn(async () => courses),
      listCourseWork: vi.fn(async (_t: string, cid: string) => courseWork[cid] ?? []),
      listMySubmissions: vi.fn(async (_t: string, cid: string) => submissions[cid] ?? []),
      listCourseWorkMaterials: vi.fn(async (_t: string, cid: string) => materials[cid] ?? []),
      listAnnouncements: vi.fn(async (_t: string, cid: string) => announcements[cid] ?? []),
      ...overrides,
    };
  }
  const oid = (hex: string) => new ObjectId(hex);

  it("syncs courses, coursework and submission status in one run", async () => {
    const userId = await student();
    const r = await runClassroomSync({ userId, trigger: "signin" }, deps());
    expect(r).toMatchObject({
      status: "succeeded",
      counts: { courses: 2, coursesCreated: 2, assignmentsCreated: 3 },
      courseErrors: [],
    });
    const list = await listAssignments(db, oid(userId));
    expect(list.map((a) => a.title).sort()).toEqual(["c1/w1", "c1/w2", "c2/w3"]);
    expect(list.find((a) => a.title === "c1/w1")?.status).toBe("turned_in");
    expect(list.find((a) => a.title === "c1/w1")?.due?.instant).toBe("2026-12-10T23:59:00Z");
    expect(await latestSyncRun(db, oid(userId))).toMatchObject({
      scope: "classroom",
      status: "succeeded",
    });
  });

  it("logs individual deadline changes on later syncs, but not every item on the first", async () => {
    const userId = await student();
    await runClassroomSync({ userId, trigger: "signin" }, deps());
    expect(
      (await listAudit(db, oid(userId))).filter((e) => e.action === "assignment.detected"),
    ).toHaveLength(0);

    const moved: Record<string, ClassroomCourseWork[]> = {
      ...courseWork,
      c1: [
        work("c1", "w1", { dueDate: { year: 2026, month: 12, day: 14 } }),
        work("c1", "w2"),
        work("c1", "w9"),
      ],
    };
    const r = await runClassroomSync(
      { userId, trigger: "schedule" },
      deps({ listCourseWork: vi.fn(async (_t: string, cid: string) => moved[cid] ?? []) }),
    );
    expect(r).toMatchObject({
      status: "succeeded",
      counts: { assignmentsCreated: 1, assignmentsUpdated: 1, deadlineChanges: 1 },
    });
    const actions = (await listAudit(db, oid(userId))).map((e) => e.action);
    expect(actions).toContain("assignment.deadline_changed");
    expect(actions).toContain("assignment.detected");
    const change = (await listAudit(db, oid(userId))).find(
      (e) => e.action === "assignment.deadline_changed",
    );
    expect(change?.metadata).toEqual({
      version: 2,
      before: "2026-12-10T23:59:00Z",
      after: "2026-12-14T23:59:00Z",
    });
  });

  it("keeps syncing other courses when one course's coursework is denied (partial run)", async () => {
    const userId = await student();
    const d = deps({
      listCourseWork: vi.fn(async (_t: string, cid: string) => {
        if (cid === "c2") throw new GoogleApiError("permission_denied", "403", 403);
        return courseWork[cid] ?? [];
      }),
    });
    const r = await runClassroomSync({ userId, trigger: "student" }, d);
    expect(r).toMatchObject({
      status: "partial",
      counts: { assignmentsCreated: 2 },
      courseErrors: [{ providerCourseId: "c2", category: "permission_denied" }],
    });
    expect((await getGoogleAccount(db, oid(userId)))?.connectionStatus).toBe("active");
  });

  it("only syncs the course list when coursework access wasn't granted", async () => {
    const userId = await student({ scopes: COURSES_ONLY });
    const d = deps();
    const r = await runClassroomSync({ userId, trigger: "signin" }, d);
    expect(r).toMatchObject({ status: "succeeded", counts: { courses: 2, assignmentsCreated: 0 } });
    expect(d.listCourseWork).not.toHaveBeenCalled();
    expect(d.listCourseWorkMaterials).not.toHaveBeenCalled();
    expect(d.listAnnouncements).not.toHaveBeenCalled();
  });

  it("syncs course materials and announcements when granted, exactly as written", async () => {
    const userId = await student({ scopes: WITH_POSTS });
    const r = await runClassroomSync({ userId, trigger: "signin" }, deps());
    expect(r).toMatchObject({ status: "succeeded", counts: { postsCreated: 2 } });
    const stored = await listCoursePosts(db, oid(userId));
    expect(stored.map((p) => [p.kind, p.title, p.text]).sort()).toEqual([
      ["announcement", null, "Quiz moved to Friday."],
      ["material", "Lab handout", "Bring a laptop."],
    ]);
    // Unchanged on the next run; a post missing from a complete listing is marked unavailable.
    const again = await runClassroomSync(
      { userId, trigger: "schedule" },
      deps({ listAnnouncements: vi.fn(async () => []) }),
    );
    expect(again).toMatchObject({ counts: { postsCreated: 0, postsUpdated: 0, postsRemoved: 1 } });
    const after = await listCoursePosts(db, oid(userId));
    expect(after.find((p) => p.kind === "announcement")?.sourceStatus).toBe("unavailable");
    expect(after.find((p) => p.kind === "material")?.sourceStatus).toBe("available");
  });

  it("marks a removed course's assignments as no longer available", async () => {
    const userId = await student();
    await runClassroomSync({ userId, trigger: "signin" }, deps());
    await runClassroomSync(
      { userId, trigger: "schedule" },
      deps({ listCourses: vi.fn(async () => courses.slice(0, 1)) }),
    );
    const list = await listAssignments(db, oid(userId));
    expect(list.find((a) => a.title === "c2/w3")?.sourceStatus).toBe("unavailable");
    expect(
      (await listCourses(db, oid(userId))).find((c) => c.name === "MATH 214")?.sourceStatus,
    ).toBe("unavailable");
  });

  it("asks for a retry on a temporary outage in one course, keeping work already saved", async () => {
    const userId = await student();
    const d = deps({
      listMySubmissions: vi.fn(async (_t: string, cid: string) => {
        if (cid === "c2") throw new GoogleApiError("unavailable", "503", 503);
        return submissions[cid] ?? [];
      }),
    });
    expect(await runClassroomSync({ userId, trigger: "student" }, d)).toEqual({
      status: "failed_retryable",
      category: "unavailable",
    });
    expect(await listAssignments(db, oid(userId))).toHaveLength(2); // c1 saved; retry is idempotent
    expect((await getGoogleAccount(db, oid(userId)))?.connectionStatus).toBe("active");
  });

  // --- token handling (Phase 3 behaviour, unchanged) ---

  it("refreshes an expiring token first and stores the new one encrypted", async () => {
    const userId = await student({ expiresInMs: 30_000 });
    const d = deps();
    await runClassroomSync({ userId, trigger: "student" }, d);
    expect(d.refreshAccessToken).toHaveBeenCalledWith("refresh-1");
    expect(d.listCourses).toHaveBeenCalledWith("new-access");
    const stored = (await getGoogleAccountCredentials(db, oid(userId)))?.encryptedAccessToken;
    if (!stored) throw new Error("access token not stored");
    expect(decrypt(stored, keyring)).toBe("new-access");
  });

  it("refreshes once and retries when Google rejects a not-yet-expired token", async () => {
    const userId = await student();
    const listCoursesMock = vi
      .fn()
      .mockRejectedValueOnce(new GoogleApiError("unauthenticated", "401", 401))
      .mockResolvedValueOnce(courses);
    const d = deps({ listCourses: listCoursesMock });
    expect((await runClassroomSync({ userId, trigger: "student" }, d)).status).toBe("succeeded");
    expect(d.refreshAccessToken).toHaveBeenCalledTimes(1);
  });

  it("marks the account needs_reauth when the grant was revoked, without retrying", async () => {
    const userId = await student({ expiresInMs: 0 });
    const d = deps({
      refreshAccessToken: async () => {
        throw new GoogleApiError("invalid_grant", "revoked", 400);
      },
    });
    expect(await runClassroomSync({ userId, trigger: "schedule" }, d)).toEqual({
      status: "failed_permanent",
      category: "invalid_grant",
    });
    expect((await getGoogleAccount(db, oid(userId)))?.connectionStatus).toBe("needs_reauth");
    expect(await runClassroomSync({ userId, trigger: "schedule" }, d)).toEqual({
      status: "skipped",
      reason: "not_active",
    });
  });

  it("records a school/permission block on the course list as a permanent error", async () => {
    const userId = await student();
    const d = deps({
      listCourses: async () => {
        throw new GoogleApiError("permission_denied", "403", 403);
      },
    });
    expect(await runClassroomSync({ userId, trigger: "student" }, d)).toEqual({
      status: "failed_permanent",
      category: "permission_denied",
    });
    const account = await getGoogleAccount(db, oid(userId));
    expect(account?.connectionStatus).toBe("error");
    expect(account?.lastErrorCategory).toBe("permission_denied");
  });

  it("skips students with no connected account", async () => {
    expect(
      await runClassroomSync({ userId: new ObjectId().toHexString(), trigger: "schedule" }, deps()),
    ).toEqual({ status: "skipped", reason: "no_account" });
  });
});

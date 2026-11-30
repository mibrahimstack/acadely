import {
  closeMongo,
  ensureDatabase,
  findOrCreateUserForGoogle,
  getDb,
  getGoogleAccount,
  getGoogleAccountCredentials,
  latestSyncRun,
  listCourses,
  upsertGoogleAccount,
} from "@acadely/database";
import { GoogleApiError, type ClassroomCourse } from "@acadely/google";
import { decrypt, encrypt, generateKeyEntry, parseKeyring } from "@acadely/security";
import type { Db } from "mongodb";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { runCourseSync, type CourseSyncDeps } from "./course-sync";

/** Real MongoDB (MONGODB_INTEGRATION=1) with a fake Google. */
const enabled = process.env.MONGODB_INTEGRATION === "1";
const keyring = parseKeyring(generateKeyEntry("v1"));
const NOW = new Date("2026-12-01T10:00:00Z");

describe.skipIf(!enabled)("course sync (real MongoDB, fake Google)", () => {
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

  async function student(opts: { expiresInMs?: number; refresh?: boolean } = {}) {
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
      refreshToken: opts.refresh === false ? null : encrypt("refresh-1", keyring),
      expiresAt: new Date(NOW.getTime() + (opts.expiresInMs ?? 3600_000)),
      grantedScopes: ["https://www.googleapis.com/auth/classroom.courses.readonly"],
    });
    return user._id.toHexString();
  }

  const courses: ClassroomCourse[] = [
    { id: "c1", name: "CS 301", courseState: "ACTIVE" },
    { id: "c2", name: "MATH 214", courseState: "ACTIVE" },
  ];

  function deps(overrides: Partial<CourseSyncDeps> = {}): CourseSyncDeps {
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
      ...overrides,
    };
  }

  it("syncs courses with a valid token and records the run", async () => {
    const userId = await student();
    const d = deps();
    expect(await runCourseSync({ userId, trigger: "signin" }, d)).toEqual({
      status: "succeeded",
      courses: 2,
      created: 2,
      updated: 0,
      unavailable: 0,
    });
    expect(d.refreshAccessToken).not.toHaveBeenCalled();
    expect(d.listCourses).toHaveBeenCalledWith("old-access");
    const { ObjectId } = await import("mongodb");
    expect((await listCourses(db, new ObjectId(userId))).map((c) => c.name)).toEqual([
      "CS 301",
      "MATH 214",
    ]);
    expect((await latestSyncRun(db, new ObjectId(userId)))?.status).toBe("succeeded");
  });

  it("refreshes an expiring token first and stores the new one encrypted", async () => {
    const userId = await student({ expiresInMs: 30_000 });
    const d = deps();
    await runCourseSync({ userId, trigger: "student" }, d);
    expect(d.refreshAccessToken).toHaveBeenCalledWith("refresh-1");
    expect(d.listCourses).toHaveBeenCalledWith("new-access");
    const { ObjectId } = await import("mongodb");
    const creds = await getGoogleAccountCredentials(db, new ObjectId(userId));
    const stored = creds?.encryptedAccessToken;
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
    expect((await runCourseSync({ userId, trigger: "student" }, d)).status).toBe("succeeded");
    expect(d.refreshAccessToken).toHaveBeenCalledTimes(1);
  });

  it("marks the account needs_reauth when the grant was revoked, without retrying", async () => {
    const userId = await student({ expiresInMs: 0 });
    const d = deps({
      refreshAccessToken: async () => {
        throw new GoogleApiError("invalid_grant", "revoked", 400);
      },
    });
    expect(await runCourseSync({ userId, trigger: "schedule" }, d)).toEqual({
      status: "failed_permanent",
      category: "invalid_grant",
    });
    const { ObjectId } = await import("mongodb");
    expect((await getGoogleAccount(db, new ObjectId(userId)))?.connectionStatus).toBe(
      "needs_reauth",
    );
    // Later jobs are skipped until the student reconnects.
    expect(await runCourseSync({ userId, trigger: "schedule" }, d)).toEqual({
      status: "skipped",
      reason: "not_active",
    });
  });

  it("records a school/permission block as a permanent error", async () => {
    const userId = await student();
    const d = deps({
      listCourses: async () => {
        throw new GoogleApiError("permission_denied", "403", 403);
      },
    });
    expect(await runCourseSync({ userId, trigger: "student" }, d)).toEqual({
      status: "failed_permanent",
      category: "permission_denied",
    });
    const { ObjectId } = await import("mongodb");
    const account = await getGoogleAccount(db, new ObjectId(userId));
    expect(account?.connectionStatus).toBe("error");
    expect(account?.lastErrorCategory).toBe("permission_denied");
  });

  it("asks for a retry on temporary Google outages and leaves the account active", async () => {
    const userId = await student();
    const d = deps({
      listCourses: async () => {
        throw new GoogleApiError("unavailable", "503", 503);
      },
    });
    expect(await runCourseSync({ userId, trigger: "student" }, d)).toEqual({
      status: "failed_retryable",
      category: "unavailable",
    });
    const { ObjectId } = await import("mongodb");
    expect((await getGoogleAccount(db, new ObjectId(userId)))?.connectionStatus).toBe("active");
    expect((await latestSyncRun(db, new ObjectId(userId)))?.errorCategory).toBe("unavailable");
  });

  it("skips students with no connected account", async () => {
    const { ObjectId } = await import("mongodb");
    expect(
      await runCourseSync({ userId: new ObjectId().toHexString(), trigger: "schedule" }, deps()),
    ).toEqual({ status: "skipped", reason: "no_account" });
  });
});

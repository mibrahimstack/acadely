import { encrypt, generateKeyEntry, parseKeyring } from "@acadely/security";
import { ObjectId, type Db } from "mongodb";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { closeMongo, getDb } from "./client";
import {
  getGoogleAccount,
  getGoogleAccountCredentials,
  markAccountRevoked,
  upsertGoogleAccount,
} from "./repositories/accounts";
import { collectionSpecs } from "./collections";
import { deleteUserData, exportUserData } from "./repositories/account-data";
import { listAudit, recordAudit } from "./repositories/activity";
import {
  getCourse,
  listCourses,
  syncCourseListing,
  type NormalizedCourse,
} from "./repositories/courses";
import { consumeOAuthState, saveOAuthState } from "./repositories/oauth-states";
import {
  createSession,
  deleteSession,
  findSession,
  SESSION_ABSOLUTE_MS,
} from "./repositories/sessions";
import { findOrCreateUserForGoogle } from "./repositories/users";
import { ensureDatabase } from "./setup";

/** Real MongoDB only (MONGODB_INTEGRATION=1; `docker compose up -d`). Throwaway database. */
const enabled = process.env.MONGODB_INTEGRATION === "1";
const ring = parseKeyring(generateKeyEntry("v1"));
const enc = (s: string) => encrypt(s, ring);

describe.skipIf(!enabled)("repositories (real MongoDB)", () => {
  let db: Db;
  beforeAll(async () => {
    db = await getDb(
      process.env.MONGODB_URI ?? "mongodb://localhost:27017",
      `acadely_repo_test_${Date.now()}`,
    );
    await ensureDatabase(db);
  });
  afterAll(async () => {
    await db.dropDatabase();
    await closeMongo();
  });

  const profile = (sub: string, email: string) => ({ sub, email, name: "Sam", picture: null });

  async function linkedUser(sub: string, email: string) {
    const { user } = await findOrCreateUserForGoogle(db, profile(sub, email));
    const accountId = await upsertGoogleAccount(db, {
      userId: user._id,
      sub,
      email,
      hostedDomain: null,
      accessToken: enc("access"),
      refreshToken: enc("refresh"),
      expiresAt: null,
      grantedScopes: ["openid"],
    });
    return { user, accountId };
  }

  describe("users and accounts", () => {
    it("identifies returning users by Google sub, not email", async () => {
      const { user } = await linkedUser("sub-1", "old@example.com");
      const again = await findOrCreateUserForGoogle(db, profile("sub-1", "new@example.com"));
      expect(again.created).toBe(false);
      expect(again.user._id.equals(user._id)).toBe(true);
      expect(again.user.email).toBe("new@example.com");
    });

    it("never exposes token material through the public accessor", async () => {
      const { user } = await linkedUser("sub-2", "two@example.com");
      const pub = await getGoogleAccount(db, user._id);
      expect(pub).not.toHaveProperty("encryptedAccessToken");
      expect(pub).not.toHaveProperty("encryptedRefreshToken");
      expect(JSON.stringify(pub)).not.toContain('"ct"');
      const creds = await getGoogleAccountCredentials(db, user._id);
      expect(creds?.encryptedRefreshToken?.ct).toBeTruthy();
    });

    it("keeps the stored refresh token when Google doesn't send a new one", async () => {
      const { user } = await linkedUser("sub-3", "three@example.com");
      const before = (await getGoogleAccountCredentials(db, user._id))?.encryptedRefreshToken;
      expect(before).toBeTruthy();
      await upsertGoogleAccount(db, {
        userId: user._id,
        sub: "sub-3",
        email: "three@example.com",
        hostedDomain: null,
        accessToken: enc("access-2"),
        refreshToken: null,
        expiresAt: null,
        grantedScopes: ["openid"],
      });
      const after = await getGoogleAccountCredentials(db, user._id);
      expect(after?.encryptedRefreshToken).toEqual(before);
      expect(after?.connectionStatus).toBe("active");
    });

    it("marks a first connection without a refresh token as needing reauth", async () => {
      const { user } = await findOrCreateUserForGoogle(db, profile("sub-4", "four@example.com"));
      await upsertGoogleAccount(db, {
        userId: user._id,
        sub: "sub-4",
        email: "four@example.com",
        hostedDomain: null,
        accessToken: enc("a"),
        refreshToken: null,
        expiresAt: null,
        grantedScopes: [],
      });
      expect((await getGoogleAccount(db, user._id))?.connectionStatus).toBe("needs_reauth");
    });

    it("refuses to move a Google account to another user", async () => {
      await linkedUser("sub-5", "five@example.com");
      await expect(
        upsertGoogleAccount(db, {
          userId: new ObjectId(),
          sub: "sub-5",
          email: "x@example.com",
          hostedDomain: null,
          accessToken: enc("a"),
          refreshToken: null,
          expiresAt: null,
          grantedScopes: [],
        }),
      ).rejects.toThrow(/different user/);
    });

    it("deletes token material on revocation", async () => {
      const { user, accountId } = await linkedUser("sub-6", "six@example.com");
      await markAccountRevoked(db, user._id, accountId);
      const creds = await getGoogleAccountCredentials(db, user._id);
      expect(creds?.connectionStatus).toBe("revoked");
      expect(creds?.encryptedAccessToken).toBeNull();
      expect(creds?.encryptedRefreshToken).toBeNull();
    });
  });

  describe("sessions", () => {
    it("stores only a hash and finds the session by raw token", async () => {
      const userId = new ObjectId();
      const { token } = await createSession(db, userId, "test-agent");
      const raw = await db.collection("sessions").findOne({ userId });
      expect(JSON.stringify(raw)).not.toContain(token);
      expect((await findSession(db, token))?.userId.equals(userId)).toBe(true);
      expect(await findSession(db, "not-a-real-token")).toBeNull();
    });

    it("expires sessions past their expiry and deletes them on sign-out", async () => {
      const t0 = new Date("2026-01-01T00:00:00Z");
      const { token } = await createSession(db, new ObjectId(), null, t0);
      expect(
        await findSession(db, token, new Date(t0.getTime() + SESSION_ABSOLUTE_MS + 1)),
      ).toBeNull();
      const live = await createSession(db, new ObjectId(), null);
      await deleteSession(db, live.token);
      expect(await findSession(db, live.token)).toBeNull();
    });
  });

  describe("OAuth state", () => {
    const base = {
      nonce: "n",
      codeVerifierEnc: enc("verifier"),
      purpose: "signin" as const,
      userId: null,
      returnTo: "/app/dashboard",
    };

    it("is single use", async () => {
      await saveOAuthState(db, { ...base, state: "state-1", browserBinding: "browser-1" });
      expect(await consumeOAuthState(db, "state-1", "browser-1")).not.toBeNull();
      expect(await consumeOAuthState(db, "state-1", "browser-1")).toBeNull();
    });

    it("is bound to the browser that started the flow", async () => {
      await saveOAuthState(db, { ...base, state: "state-2", browserBinding: "browser-A" });
      expect(await consumeOAuthState(db, "state-2", "browser-B")).toBeNull();
      // Consumed by the failed attempt too: an attacker can't retry with another binding.
      expect(await consumeOAuthState(db, "state-2", "browser-A")).toBeNull();
    });

    it("expires after 10 minutes", async () => {
      const t0 = new Date();
      await saveOAuthState(db, { ...base, state: "state-3", browserBinding: "b" }, t0);
      expect(
        await consumeOAuthState(db, "state-3", "b", new Date(t0.getTime() + 11 * 60_000)),
      ).toBeNull();
    });
  });

  describe("courses", () => {
    const course = (id: string, name: string): NormalizedCourse => ({
      providerCourseId: id,
      name,
      section: null,
      description: null,
      room: null,
      courseState: "ACTIVE",
      sourceUrl: null,
      providerUpdatedAt: null,
      raw: { id, name },
    });

    it("upserts listings and marks missing courses unavailable instead of deleting", async () => {
      const { user, accountId } = await linkedUser("sub-c1", "c1@example.com");
      expect(
        await syncCourseListing(db, user._id, accountId, [course("1", "A"), course("2", "B")]),
      ).toEqual({ created: 2, updated: 0, unavailable: 0 });
      expect(await syncCourseListing(db, user._id, accountId, [course("1", "A2")])).toEqual({
        created: 0,
        updated: 1,
        unavailable: 1,
      });
      const list = await listCourses(db, user._id);
      expect(list.map((c) => [c.name, c.sourceStatus])).toEqual([
        ["A2", "available"],
        ["B", "unavailable"],
      ]);
      expect(list[0]).not.toHaveProperty("raw");
    });

    it("isolates users: one student can't read another's course", async () => {
      const a = await linkedUser("sub-iso-a", "a@example.com");
      const b = await linkedUser("sub-iso-b", "b@example.com");
      await syncCourseListing(db, a.user._id, a.accountId, [course("shared-id", "A's course")]);
      const [aCourse] = await listCourses(db, a.user._id);
      if (!aCourse) throw new Error("course not created");
      expect(await getCourse(db, b.user._id, aCourse._id)).toBeNull();
      expect(await listCourses(db, b.user._id)).toEqual([]);
    });
  });

  it("records audit entries with the actor", async () => {
    const userId = new ObjectId();
    // Same millisecond on purpose (happened on fast CI): order must still be newest first.
    const sameInstant = new Date("2026-12-01T09:00:00.000Z");
    await recordAudit(db, { userId, action: "auth.signed_in", actor: "student" }, sameInstant);
    await recordAudit(
      db,
      { userId, action: "sync.courses.completed", actor: "system", metadata: { courses: 3 } },
      sameInstant,
    );
    const log = await listAudit(db, userId);
    expect(log.map((e) => [e.action, e.actor])).toEqual([
      ["sync.courses.completed", "system"],
      ["auth.signed_in", "student"],
    ]);
  });

  it("exports without token material and deletes everything a student owns", async () => {
    const { user, accountId } = await linkedUser("sub-del", "del@example.com");
    await syncCourseListing(db, user._id, accountId, [
      {
        providerCourseId: "d1",
        name: "D",
        section: null,
        description: null,
        room: null,
        courseState: null,
        sourceUrl: null,
        providerUpdatedAt: null,
        raw: {},
      },
    ]);
    await createSession(db, user._id, null);
    await recordAudit(db, { userId: user._id, action: "x", actor: "student" });
    const other = await linkedUser("sub-keep", "keep@example.com");

    const exported = await exportUserData(db, user._id);
    expect(JSON.stringify(exported)).not.toMatch(/encrypted(Access|Refresh)Token|"ct"/);
    expect(exported.courses).toHaveLength(1);
    // Every user-scoped collection is present, without session hashes or raw payloads.
    for (const spec of collectionSpecs.filter((c) => c.userScoped))
      expect(exported.collections).toHaveProperty(spec.name);
    expect(exported.collections.sessions).toHaveLength(1);
    expect(JSON.stringify(exported)).not.toMatch(/sessionHash|"raw"/);

    const deleted = await deleteUserData(db, user._id);
    expect(deleted).toMatchObject({
      users: 1,
      courses: 1,
      sessions: 1,
      connectedAccounts: 1,
      auditLogs: 1,
    });
    for (const name of ["courses", "sessions", "connectedAccounts", "auditLogs"]) {
      expect(await db.collection(name).countDocuments({ userId: user._id })).toBe(0);
    }
    expect(await db.collection("users").countDocuments({ _id: other.user._id })).toBe(1);
  });
});

import type { ObjectId } from "mongodb";
import {
  closeMongo,
  ensureDatabase,
  findSession,
  getDb,
  getGoogleAccount,
  getGoogleAccountCredentials,
  listAudit,
} from "@acadely/database";
import { GoogleApiError, type GoogleIdentity, type TokenSet } from "@acadely/google";
import { decrypt, generateKeyEntry, parseKeyring } from "@acadely/security";
import type { Db } from "mongodb";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import {
  completeSignIn,
  disconnectGoogle,
  safeReturnTo,
  startSignIn,
  type GoogleAuthDeps,
} from "./auth-service";

/** Real MongoDB (MONGODB_INTEGRATION=1) with a fake Google. No Google endpoint is called. */
const enabled = process.env.MONGODB_INTEGRATION === "1";
const keyring = parseKeyring(generateKeyEntry("v1"));

function fakeGoogle(overrides: Partial<GoogleAuthDeps> = {}, who: Partial<GoogleIdentity> = {}) {
  const seen: { nonce?: string; state?: string; verifier?: string; scopes?: readonly string[] } =
    {};
  const identity: GoogleIdentity = {
    sub: "g-123",
    email: "sam@uni.edu",
    emailVerified: true,
    name: "Sam",
    picture: null,
    hostedDomain: "uni.edu",
    ...who,
  };
  const tokens: TokenSet = {
    accessToken: "ya29.access",
    refreshToken: "1//refresh",
    expiresAt: new Date(Date.now() + 3600_000),
    idToken: "id-token",
    grantedScopes: ["openid", "https://www.googleapis.com/auth/classroom.courses.readonly"],
  };
  const deps: GoogleAuthDeps = {
    createPkcePair: async () => ({ verifier: "verifier-xyz", challenge: "challenge-xyz" }),
    authorizationUrl: (o) => {
      seen.nonce = o.nonce;
      seen.state = o.state;
      seen.scopes = o.scopes;
      return `https://accounts.google.com/o/oauth2/v2/auth?state=${o.state}`;
    },
    drivePickerUrl: (o) => {
      seen.state = o.state;
      return `https://accounts.google.com/o/oauth2/v2/auth?state=${o.state}`;
    },
    exchangeCode: vi.fn(async (_code: string, verifier: string) => {
      seen.verifier = verifier;
      return tokens;
    }),
    verifyIdentity: vi.fn(async (_id: string, nonce: string) => {
      if (nonce !== seen.nonce) throw new GoogleApiError("unauthenticated", "nonce mismatch");
      return identity;
    }),
    revokeToken: vi.fn(async () => true),
    ...overrides,
  };
  return { deps, seen, identity, tokens };
}

describe.skipIf(!enabled)("Google sign-in flow (real MongoDB, fake Google)", () => {
  let db: Db;
  beforeAll(async () => {
    db = await getDb(
      process.env.MONGODB_URI ?? "mongodb://localhost:27017",
      `acadely_auth_test_${Date.now()}`,
    );
    await ensureDatabase(db);
  });
  afterAll(async () => {
    await db.dropDatabase();
    await closeMongo();
  });

  async function signIn(
    g = fakeGoogle(),
    opts: {
      binding?: string;
      returnTo?: string;
      purpose?: "signin" | "connect_gmail";
      userId?: ObjectId;
    } = {},
  ) {
    const start = await startSignIn({
      db,
      keyring,
      google: g.deps,
      purpose: opts.purpose ?? "signin",
      userId: opts.userId ?? null,
      returnTo: opts.returnTo ?? null,
    });
    const onConnected = vi.fn(async () => {});
    const result = await completeSignIn({
      db,
      keyring,
      google: g.deps,
      query: { code: "auth-code", state: g.seen.state!, error: null },
      browserBinding: opts.binding ?? start.browserBinding,
      userAgent: "vitest",
      onConnected,
    });
    return { start, result, onConnected };
  }

  it("signs in, stores encrypted tokens, creates a session and queues a sync", async () => {
    const g = fakeGoogle();
    const { result, onConnected } = await signIn(g);
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    expect(g.seen.verifier).toBe("verifier-xyz"); // PKCE verifier round-tripped through encrypted storage
    expect((await findSession(db, result.sessionToken))?.userId.equals(result.userId)).toBe(true);
    expect(result.returnTo).toBe("/app/dashboard");
    expect(onConnected).toHaveBeenCalledWith(result.userId, "signin");

    const creds = await getGoogleAccountCredentials(db, result.userId);
    expect(JSON.stringify(creds)).not.toContain("ya29.access");
    expect(decrypt(creds!.encryptedAccessToken!, keyring)).toBe("ya29.access");
    expect(decrypt(creds!.encryptedRefreshToken!, keyring)).toBe("1//refresh");

    const pub = await getGoogleAccount(db, result.userId);
    expect(pub?.grantedScopes).toEqual(g.tokens.grantedScopes);
    expect((await listAudit(db, result.userId)).map((e) => e.action)).toContain("auth.signed_in");
  });

  it("rejects a replayed callback (state is single use)", async () => {
    const g = fakeGoogle();
    const { start } = await signIn(g);
    const replay = await completeSignIn({
      db,
      keyring,
      google: g.deps,
      query: { code: "auth-code", state: g.seen.state!, error: null },
      browserBinding: start.browserBinding,
      userAgent: null,
    });
    expect(replay).toEqual({ ok: false, error: "state_invalid" });
  });

  it("rejects a callback from a different browser (login CSRF)", async () => {
    const { result } = await signIn(fakeGoogle(), { binding: "attacker-browser" });
    expect(result).toEqual({ ok: false, error: "state_invalid" });
  });

  it("rejects an ID token with the wrong nonce", async () => {
    const g = fakeGoogle();
    g.deps.verifyIdentity = async () => {
      throw new GoogleApiError("unauthenticated", "nonce mismatch");
    };
    expect((await signIn(g)).result).toEqual({
      ok: false,
      error: "unauthenticated",
      purpose: "signin",
    });
  });

  it("rejects unverified email addresses", async () => {
    const g = fakeGoogle();
    g.deps.verifyIdentity = async () => ({ ...g.identity, emailVerified: false });
    expect((await signIn(g)).result).toEqual({ ok: false, error: "email_unverified" });
  });

  it("reports the student cancelling on Google's consent screen", async () => {
    const g = fakeGoogle();
    const start = await startSignIn({
      db,
      keyring,
      google: g.deps,
      purpose: "signin",
      userId: null,
    });
    const result = await completeSignIn({
      db,
      keyring,
      google: g.deps,
      query: { code: null, state: g.seen.state!, error: "access_denied" },
      browserBinding: start.browserBinding,
      userAgent: null,
    });
    expect(result).toEqual({ ok: false, error: "access_denied", purpose: "signin" });
  });

  it("maps a failed code exchange to its category and creates no session", async () => {
    const g = fakeGoogle({
      exchangeCode: async () => {
        throw new GoogleApiError("misconfigured", "bad client");
      },
    });
    expect((await signIn(g)).result).toEqual({
      ok: false,
      error: "misconfigured",
      purpose: "signin",
    });
  });

  it("refuses a different Google account that reuses an existing email (no takeover by email)", async () => {
    await signIn(fakeGoogle({}, { sub: "g-original", email: "reused@uni.edu" }));
    const { result } = await signIn(
      fakeGoogle({}, { sub: "g-new-account", email: "reused@uni.edu" }),
    );
    expect(result).toEqual({ ok: false, error: "account_conflict", purpose: "signin" });
  });

  it("connecting Gmail asks for gmail.readonly and must come back as the same account", async () => {
    const first = await signIn(fakeGoogle({}, { sub: "g-gmail", email: "gm@uni.edu" }));
    if (!first.result.ok) throw new Error("sign-in failed");
    const userId = first.result.userId;

    const other = fakeGoogle({}, { sub: "g-someone-else", email: "else@uni.edu" });
    const wrong = await signIn(other, { purpose: "connect_gmail", userId });
    expect(other.seen.scopes).toEqual([
      "openid",
      "email",
      "profile",
      "https://www.googleapis.com/auth/gmail.readonly",
    ]);
    expect(wrong.result).toEqual({
      ok: false,
      error: "account_mismatch",
      purpose: "connect_gmail",
    });
    expect(wrong.onConnected).not.toHaveBeenCalled();

    const same = fakeGoogle({}, { sub: "g-gmail", email: "gm@uni.edu" });
    const ok = await signIn(same, { purpose: "connect_gmail", userId });
    expect(ok.result).toMatchObject({ ok: true, userId });
    expect(ok.onConnected).toHaveBeenCalledWith(userId, "connect_gmail");
  });

  it("only allows /app/ paths as return targets", () => {
    expect(safeReturnTo("/app/courses")).toBe("/app/courses");
    for (const bad of ["https://evil.example", "//evil.example", "/app\\..\\x", "/signin", null]) {
      expect(safeReturnTo(bad)).toBe("/app/dashboard");
    }
  });

  it("disconnect revokes at Google, then deletes tokens", async () => {
    const g = fakeGoogle({}, { sub: "g-disconnect", email: "disconnect@uni.edu" });
    const { result } = await signIn(g);
    if (!result.ok) throw new Error("sign-in failed");
    const out = await disconnectGoogle({ db, keyring, google: g.deps, userId: result.userId });
    expect(out).toEqual({ ok: true, revokedAtGoogle: true });
    expect(g.deps.revokeToken).toHaveBeenCalledWith("1//refresh");
    const creds = await getGoogleAccountCredentials(db, result.userId);
    expect(creds?.connectionStatus).toBe("revoked");
    expect(creds?.encryptedRefreshToken).toBeNull();
  });

  it("keeps tokens when Google can't be reached during disconnect", async () => {
    const g = fakeGoogle({}, { sub: "g-unreachable", email: "unreachable@uni.edu" });
    const { result } = await signIn(g);
    if (!result.ok) throw new Error("sign-in failed");
    g.deps.revokeToken = async () => {
      throw new GoogleApiError("network", "down");
    };
    expect(await disconnectGoogle({ db, keyring, google: g.deps, userId: result.userId })).toEqual({
      ok: false,
      error: "network",
    });
    expect((await getGoogleAccountCredentials(db, result.userId))?.connectionStatus).toBe("active");
  });
});

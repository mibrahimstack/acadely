import { describe, expect, it, vi } from "vitest";
import { ClassroomClient } from "./classroom";
import { GoogleApiError } from "./errors";
import {
  buildAuthorizationUrl,
  createOAuthClient,
  createPkcePair,
  exchangeCode,
  revokeToken,
  verifyIdentity,
} from "./oauth";
import {
  CLASSROOM_SCOPES,
  classroomCapabilities,
  parseGrantedScopes,
  SIGN_IN_REQUEST_SCOPES,
} from "./scopes";

const config = {
  clientId: "client-123.apps.googleusercontent.com",
  clientSecret: "test-secret",
  redirectUri: "http://localhost:3000/api/auth/google/callback",
};

describe("scopes", () => {
  it("requests only read-only student scopes", () => {
    for (const s of SIGN_IN_REQUEST_SCOPES.filter((s) => s.includes("classroom"))) {
      expect(s).toMatch(/\.readonly$/);
      expect(s).not.toMatch(/students|teacher|rosters|profile\.emails/);
    }
  });

  it("accepts the alias name Google returns for the coursework scope (seen in a real sign-in)", () => {
    // Exactly the scope string Google returned on 2026-11-30 after all 7 scopes were granted.
    const granted = parseGrantedScopes(
      "https://www.googleapis.com/auth/classroom.announcements.readonly https://www.googleapis.com/auth/classroom.courses.readonly https://www.googleapis.com/auth/classroom.courseworkmaterials.readonly https://www.googleapis.com/auth/classroom.student-submissions.me.readonly https://www.googleapis.com/auth/userinfo.email https://www.googleapis.com/auth/userinfo.profile openid",
    );
    expect(classroomCapabilities(granted)).toEqual({
      courses: true,
      coursework: true,
      materials: true,
      announcements: true,
    });
  });

  it("derives capabilities from what was actually granted", () => {
    const granted = parseGrantedScopes(
      `openid ${CLASSROOM_SCOPES.courses}  ${CLASSROOM_SCOPES.coursework} openid`,
    );
    expect(granted).toHaveLength(3);
    expect(classroomCapabilities(granted)).toEqual({
      courses: true,
      coursework: true,
      materials: false,
      announcements: false,
    });
    expect(parseGrantedScopes(undefined)).toEqual([]);
  });
});

describe("authorization URL", () => {
  it("includes state, nonce, PKCE S256, offline access and incremental auth", async () => {
    const client = createOAuthClient(config);
    const { verifier, challenge } = await createPkcePair(client);
    expect(verifier.length).toBeGreaterThanOrEqual(43);
    const url = new URL(
      buildAuthorizationUrl(client, {
        scopes: SIGN_IN_REQUEST_SCOPES,
        state: "st4te",
        nonce: "n0nce",
        codeChallenge: challenge,
      }),
    );
    const q = url.searchParams;
    expect(url.origin + url.pathname).toBe("https://accounts.google.com/o/oauth2/v2/auth");
    expect(q.get("state")).toBe("st4te");
    expect(q.get("nonce")).toBe("n0nce");
    expect(q.get("code_challenge_method")).toBe("S256");
    expect(q.get("code_challenge")).toBe(challenge);
    expect(q.get("access_type")).toBe("offline");
    expect(q.get("include_granted_scopes")).toBe("true");
    expect(q.get("redirect_uri")).toBe(config.redirectUri);
    expect(q.get("scope")?.split(" ")).toEqual([...SIGN_IN_REQUEST_SCOPES]);
    expect(q.get("prompt")).toBe("select_account");
  });

  it("forces consent only when asked (to obtain a new refresh token)", () => {
    const client = createOAuthClient(config);
    const url = new URL(
      buildAuthorizationUrl(client, {
        scopes: ["openid"],
        state: "s",
        nonce: "n",
        codeChallenge: "c",
        forceConsent: true,
      }),
    );
    expect(url.searchParams.get("prompt")).toBe("consent select_account");
  });
});

describe("token exchange and identity", () => {
  it("returns tokens with the scopes actually granted", async () => {
    const client = createOAuthClient(config);
    vi.spyOn(client, "getToken").mockResolvedValue({
      tokens: {
        access_token: "at",
        refresh_token: "rt",
        expiry_date: 1_800_000_000_000,
        id_token: "idt",
        scope: `openid ${CLASSROOM_SCOPES.courses}`,
      },
      res: null,
    } as never);
    const t = await exchangeCode(client, "code", "verifier");
    expect(client.getToken).toHaveBeenCalledWith({ code: "code", codeVerifier: "verifier" });
    expect(t.grantedScopes).toEqual([CLASSROOM_SCOPES.courses, "openid"].sort());
    expect(t.refreshToken).toBe("rt");
  });

  it("maps token endpoint errors to categories", async () => {
    const client = createOAuthClient(config);
    vi.spyOn(client, "getToken").mockRejectedValue({
      response: { status: 400, data: { error: "invalid_grant" } },
    });
    await expect(exchangeCode(client, "code", "v")).rejects.toMatchObject({
      category: "invalid_grant",
      status: 400,
    });

    vi.spyOn(client, "getToken").mockRejectedValue({
      response: { status: 401, data: { error: "invalid_client" } },
    });
    await expect(exchangeCode(client, "code", "v")).rejects.toMatchObject({
      category: "misconfigured",
    });

    vi.spyOn(client, "getToken").mockRejectedValue(new Error("ECONNRESET"));
    await expect(exchangeCode(client, "code", "v")).rejects.toMatchObject({ category: "network" });
  });

  const ticket = (payload: object) => ({ getPayload: () => payload }) as never;

  it("rejects an ID token whose nonce doesn't match (replay protection)", async () => {
    const client = createOAuthClient(config);
    vi.spyOn(client, "verifyIdToken").mockResolvedValue(
      ticket({ sub: "1", email: "a@b.c", nonce: "other" }),
    );
    await expect(verifyIdentity(client, "idt", config.clientId, "expected")).rejects.toMatchObject({
      category: "unauthenticated",
    });
  });

  it("rejects ID tokens that fail signature/audience checks", async () => {
    const client = createOAuthClient(config);
    vi.spyOn(client, "verifyIdToken").mockRejectedValue(new Error("Wrong recipient"));
    await expect(verifyIdentity(client, "idt", config.clientId, "n")).rejects.toBeInstanceOf(
      GoogleApiError,
    );
  });

  it("returns the identity keyed by sub, with the hosted domain from the signed token", async () => {
    const client = createOAuthClient(config);
    vi.spyOn(client, "verifyIdToken").mockResolvedValue(
      ticket({
        sub: "1089",
        email: "s@uni.edu",
        email_verified: true,
        name: "Sam",
        nonce: "n",
        hd: "uni.edu",
      }),
    );
    expect(await verifyIdentity(client, "idt", config.clientId, "n")).toEqual({
      sub: "1089",
      email: "s@uni.edu",
      emailVerified: true,
      name: "Sam",
      picture: null,
      hostedDomain: "uni.edu",
    });
  });

  it("treats an already-invalid token as revoked", async () => {
    const client = createOAuthClient(config);
    vi.spyOn(client, "revokeToken").mockRejectedValue({
      response: { status: 400, data: { error: "invalid_token" } },
    });
    expect(await revokeToken(client, "rt")).toBe(false);
  });
});

function jsonResponse(body: unknown, status = 200, headers: Record<string, string> = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", ...headers },
  });
}

describe("Classroom client", () => {
  const sleep = vi.fn(async () => {});

  it("follows pagination and sends the bearer token", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        jsonResponse({ courses: [{ id: "1", name: "A" }], nextPageToken: "p2" }),
      )
      .mockResolvedValueOnce(jsonResponse({ courses: [{ id: "2", name: "B" }] }));
    const client = new ClassroomClient({ accessToken: "at", fetch: fetchMock, sleep });
    const courses = await client.listCourses();
    expect(courses.map((c) => c.id)).toEqual(["1", "2"]);
    const first = fetchMock.mock.calls[0];
    if (!first) throw new Error("no request made");
    const [url1, init] = first;
    expect(String(url1)).toContain("/v1/courses?studentId=me&courseStates=ACTIVE&pageSize=100");
    expect(init.headers.Authorization).toBe("Bearer at");
    expect(String(fetchMock.mock.calls[1]?.[0])).toContain("pageToken=p2");
  });

  it("returns an empty list when the student has no courses", async () => {
    const client = new ClassroomClient({
      accessToken: "at",
      fetch: vi.fn().mockResolvedValue(jsonResponse({})),
      sleep,
    });
    expect(await client.listCourses()).toEqual([]);
  });

  it("retries 5xx and 429, then succeeds", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse({}, 503))
      .mockResolvedValueOnce(jsonResponse({}, 429, { "retry-after": "2" }))
      .mockResolvedValueOnce(
        jsonResponse({ courseWork: [{ id: "w1", courseId: "1", title: "Lab" }] }),
      );
    const client = new ClassroomClient({ accessToken: "at", fetch: fetchMock, sleep });
    expect(await client.listCourseWork("1")).toHaveLength(1);
    expect(sleep).toHaveBeenLastCalledWith(2000);
  });

  it("does not retry permission errors and keeps Google's reason", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      jsonResponse(
        {
          error: {
            code: 403,
            status: "PERMISSION_DENIED",
            details: [{ reason: "ACCESS_TOKEN_SCOPE_INSUFFICIENT" }],
          },
        },
        403,
      ),
    );
    const client = new ClassroomClient({ accessToken: "at", fetch: fetchMock, sleep });
    await expect(client.listCourses()).rejects.toMatchObject({
      category: "permission_denied",
      status: 403,
      reason: "ACCESS_TOKEN_SCOPE_INSUFFICIENT",
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("surfaces network failures after retries", async () => {
    const client = new ClassroomClient({
      accessToken: "at",
      fetch: vi.fn().mockRejectedValue(new TypeError("fetch failed")),
      sleep,
    });
    await expect(client.listCourses()).rejects.toMatchObject({ category: "network" });
  });

  it("refuses to return a truncated listing", async () => {
    const fetchMock = vi.fn(async () =>
      jsonResponse({ courses: [{ id: "x", name: "x" }], nextPageToken: "more" }),
    );
    const client = new ClassroomClient({ accessToken: "at", fetch: fetchMock, sleep });
    await expect(client.listCourses()).rejects.toThrow(/exceeded/);
  });
});

describe("normalizeCourse", async () => {
  const { normalizeCourse } = await import("./normalize");
  it("copies fields as given and leaves absent ones null", () => {
    const n = normalizeCourse({
      id: "42",
      name: "CS 301",
      alternateLink: "https://classroom.google.com/c/42",
      courseState: "ACTIVE",
    });
    expect(n).toMatchObject({
      providerCourseId: "42",
      name: "CS 301",
      section: null,
      room: null,
      sourceUrl: "https://classroom.google.com/c/42",
    });
    expect(n.raw).toEqual({
      id: "42",
      name: "CS 301",
      alternateLink: "https://classroom.google.com/c/42",
      courseState: "ACTIVE",
    });
  });
});

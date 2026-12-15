import { peekOAuthPurpose } from "@acadely/database";
import { DriveClient } from "@acadely/google";
import { randomToken } from "@acadely/security";
import { NextResponse, type NextRequest } from "next/server";
import { outcomeToQuery } from "@/lib/drive-pick-outcome";
import { aiEngine } from "@/lib/server/analysis";
import { authConfig } from "@/lib/server/auth-config";
import { completeSignIn } from "@/lib/server/auth-service";
import {
  CSRF_COOKIE,
  csrfCookieOptions,
  OAUTH_BINDING_COOKIE,
  SESSION_COOKIE,
  sessionCookieOptions,
} from "@/lib/server/cookies";
import { appDb } from "@/lib/server/db";
import { completeDrivePick } from "@/lib/server/drive-pick";
import { requestIndexing } from "@/lib/server/indexing";
import { checkRateLimit, clientIp, limits } from "@/lib/server/rate-limit";
import { getOptionalUser } from "@/lib/server/session";
import { enqueueCourseSync, enqueueGmailScan } from "@/lib/server/sync";

/** GET /api/auth/google/callback?code&state (or ?error) — Google redirects here. */
export async function GET(request: NextRequest) {
  const fail = (error: string) => {
    const res = NextResponse.redirect(new URL(`/signin?error=${error}`, request.url));
    res.cookies.delete({ name: OAUTH_BINDING_COOKIE, path: "/api/auth" });
    return res;
  };

  if (await checkRateLimit(limits.authCallback, clientIp(request.headers)))
    return fail("too_many_requests");
  const config = authConfig();
  if (!config.configured) return fail("not_configured");

  const q = request.nextUrl.searchParams;
  const state = q.get("state");
  const db = await appDb();
  const browserBinding = request.cookies.get(OAUTH_BINDING_COOKIE)?.value;

  if (state && (await peekOAuthPurpose(db, state)) === "pick_drive") {
    const userId = (await getOptionalUser())?.user._id ?? null;
    const picked = await completeDrivePick({
      db,
      keyring: config.keyring,
      google: config.google,
      drive: (accessToken) => new DriveClient({ accessToken }),
      parse: (bytes) => aiEngine().parse(bytes),
      query: {
        code: q.get("code"),
        state,
        error: q.get("error"),
        picked: q.get("picked_file_ids"),
      },
      browserBinding,
      userId,
    });
    if (!picked.ok) return fail("state_invalid");
    if (picked.changed && userId) await requestIndexing(userId);
    const page = `/app/assignments/${picked.assignmentId.toHexString()}`;
    const res = NextResponse.redirect(
      new URL(`${page}?${outcomeToQuery(picked.outcome)}`, request.url),
    );
    res.cookies.delete({ name: OAUTH_BINDING_COOKIE, path: "/api/auth" });
    return res;
  }

  const result = await completeSignIn({
    db,
    keyring: config.keyring,
    google: config.google,
    query: { code: q.get("code"), state, error: q.get("error") },
    browserBinding,
    userAgent: request.headers.get("user-agent"),
    onConnected: (userId, purpose) =>
      purpose === "connect_gmail" ? enqueueGmailScan(userId) : enqueueCourseSync(userId, "signin"),
  });
  if (!result.ok) {
    // A failed Gmail connection leaves the student signed in: back to Settings with the reason.
    if (result.purpose === "connect_gmail") {
      const res = NextResponse.redirect(
        new URL(`/app/settings?gmailError=${result.error}#gmail`, request.url),
      );
      res.cookies.delete({ name: OAUTH_BINDING_COOKIE, path: "/api/auth" });
      return res;
    }
    return fail(result.error);
  }

  const res = NextResponse.redirect(new URL(result.returnTo, request.url));
  res.cookies.set(
    SESSION_COOKIE,
    result.sessionToken,
    sessionCookieOptions(result.sessionExpiresAt),
  );
  res.cookies.set(CSRF_COOKIE, randomToken(), csrfCookieOptions(result.sessionExpiresAt));
  res.cookies.delete({ name: OAUTH_BINDING_COOKIE, path: "/api/auth" });
  return res;
}

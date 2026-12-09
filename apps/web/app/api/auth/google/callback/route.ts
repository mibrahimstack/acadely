import { randomToken } from "@acadely/security";
import { NextResponse, type NextRequest } from "next/server";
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
import { checkRateLimit, clientIp, limits } from "@/lib/server/rate-limit";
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
  const result = await completeSignIn({
    db: await appDb(),
    keyring: config.keyring,
    google: config.google,
    query: { code: q.get("code"), state: q.get("state"), error: q.get("error") },
    browserBinding: request.cookies.get(OAUTH_BINDING_COOKIE)?.value,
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

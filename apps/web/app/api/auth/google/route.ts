import { NextResponse, type NextRequest } from "next/server";
import { authConfig } from "@/lib/server/auth-config";
import { startSignIn } from "@/lib/server/auth-service";
import { OAUTH_BINDING_COOKIE, oauthBindingCookieOptions } from "@/lib/server/cookies";
import { appDb } from "@/lib/server/db";
import { checkRateLimit, clientIp, limits } from "@/lib/server/rate-limit";
import { getOptionalUser } from "@/lib/server/session";

/**
 * GET /api/auth/google?intent=signin|reconnect&returnTo=/app/...
 * Starts Google OAuth: stores state, nonce and the PKCE verifier (encrypted), binds the
 * attempt to this browser with a short-lived cookie, and redirects to Google.
 */
export async function GET(request: NextRequest) {
  const signin = (error: string) =>
    NextResponse.redirect(new URL(`/signin?error=${error}`, request.url));

  if (await checkRateLimit(limits.authStart, clientIp(request.headers)))
    return signin("too_many_requests");
  const config = authConfig();
  if (!config.configured) return signin("not_configured");

  const intent =
    request.nextUrl.searchParams.get("intent") === "reconnect" ? "reconnect" : "signin";
  const current = intent === "reconnect" ? await getOptionalUser() : null;
  if (intent === "reconnect" && !current) return signin("state_invalid");

  const { url, browserBinding } = await startSignIn({
    db: await appDb(),
    keyring: config.keyring,
    google: config.google,
    purpose: intent,
    userId: current?.user._id ?? null,
    returnTo: request.nextUrl.searchParams.get("returnTo"),
    ...(current?.account?.email ? { loginHint: current.account.email } : {}),
    // Reconnecting after the refresh token was lost needs fresh consent to get a new one.
    forceConsent: intent === "reconnect",
  });
  const res = NextResponse.redirect(url);
  res.cookies.set(OAUTH_BINDING_COOKIE, browserBinding, oauthBindingCookieOptions());
  return res;
}

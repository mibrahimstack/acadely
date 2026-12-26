import { NextResponse, type NextRequest } from "next/server";
import { authConfig } from "@/lib/server/auth-config";
import { startSignIn } from "@/lib/server/auth-service";
import { OAUTH_BINDING_COOKIE, oauthBindingCookieOptions } from "@/lib/server/cookies";
import { appDb } from "@/lib/server/db";
import { checkRateLimit, clientIp, limits } from "@/lib/server/rate-limit";
import { getOptionalUser } from "@/lib/server/session";

/**
 * GET /api/auth/google?intent=signin|reconnect|connect_gmail&returnTo=/app/...
 * Starts Google OAuth: stores state, nonce and the PKCE verifier (encrypted), binds the
 * attempt to this browser with a short-lived cookie, and redirects to Google.
 */
export async function GET(request: NextRequest) {
  const signin = (error: string) =>
    NextResponse.redirect(new URL(`/signin?error=${error}`, request.url));

  // Before the rate limit: a demo-only server has no Redis to count attempts in.
  const config = authConfig();
  if (!config.configured) return signin("not_configured");
  if (await checkRateLimit(limits.authStart, clientIp(request.headers)))
    return signin("too_many_requests");

  const requested = request.nextUrl.searchParams.get("intent");
  const intent = requested === "reconnect" || requested === "connect_gmail" ? requested : "signin";
  const current = intent !== "signin" ? await getOptionalUser() : null;
  if (intent !== "signin" && !current) return signin("state_invalid");

  const { url, browserBinding } = await startSignIn({
    db: await appDb(),
    keyring: config.keyring,
    google: config.google,
    purpose: intent,
    userId: current?.user._id ?? null,
    returnTo:
      request.nextUrl.searchParams.get("returnTo") ??
      (intent === "connect_gmail" ? "/app/settings" : null),
    ...(current?.account?.email ? { loginHint: current.account.email } : {}),
    // Reconnecting after the refresh token was lost needs fresh consent to get a new one.
    // Connecting Gmail also asks for consent, so the stored refresh token covers Gmail too.
    forceConsent: intent !== "signin",
  });
  const res = NextResponse.redirect(url);
  res.cookies.set(OAUTH_BINDING_COOKIE, browserBinding, oauthBindingCookieOptions());
  return res;
}

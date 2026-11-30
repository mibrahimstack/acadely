import "server-only";
import { serverEnv } from "./env";

export const SESSION_COOKIE = "acadely_session";
export const CSRF_COOKIE = "acadely_csrf";
export const OAUTH_BINDING_COOKIE = "acadely_oauth";
export const CSRF_HEADER = "x-acadely-csrf";

/** Secure cookies in production; on http://localhost in dev the Secure flag is omitted. */
export function cookieSecure(): boolean {
  return serverEnv().NODE_ENV === "production";
}

export function sessionCookieOptions(expires: Date) {
  return { httpOnly: true, secure: cookieSecure(), sameSite: "lax" as const, path: "/", expires };
}

/** Readable by the page's JS so it can echo it in the CSRF header (double-submit). */
export function csrfCookieOptions(expires: Date) {
  return { httpOnly: false, secure: cookieSecure(), sameSite: "lax" as const, path: "/", expires };
}

/** Only sent to the callback; SameSite=Lax so it survives Google's top-level redirect back. */
export function oauthBindingCookieOptions() {
  return {
    httpOnly: true,
    secure: cookieSecure(),
    sameSite: "lax" as const,
    path: "/api/auth",
    maxAge: 600,
  };
}

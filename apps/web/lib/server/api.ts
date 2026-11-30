import "server-only";
import { cookies } from "next/headers";
import { apiError } from "./api-error";
import { CSRF_COOKIE, CSRF_HEADER } from "./cookies";
import { verifyCsrf } from "./csrf";
import { serverEnv } from "./env";
import { checkRateLimit, type RateLimit } from "./rate-limit";
import { getOptionalUser, type CurrentUser } from "./session";

type Guarded = { ok: true; current: CurrentUser } | { ok: false; response: Response };

/**
 * Standard guard for protected API routes: a valid session (401), CSRF protection on writes
 * (403 FORBIDDEN), and an optional per-user rate limit (429).
 */
export async function guardApi(
  request: Request,
  opts: { rateLimit?: RateLimit } = {},
): Promise<Guarded> {
  const current = await getOptionalUser();
  if (!current) return { ok: false, response: apiError("UNAUTHENTICATED", "Sign in to continue.") };

  const csrfOk = verifyCsrf({
    method: request.method,
    origin: request.headers.get("origin"),
    appOrigin: new URL(serverEnv().APP_URL).origin,
    headerToken: request.headers.get(CSRF_HEADER),
    cookieToken: (await cookies()).get(CSRF_COOKIE)?.value,
  });
  if (!csrfOk) {
    return {
      ok: false,
      response: apiError(
        "FORBIDDEN",
        "Request blocked by cross-site request protection. Reload the page and try again.",
      ),
    };
  }

  if (opts.rateLimit) {
    const wait = await checkRateLimit(opts.rateLimit, current.user._id.toHexString());
    if (wait > 0) {
      const res = apiError("RATE_LIMITED", "Too many requests. Try again shortly.");
      res.headers.set("Retry-After", String(wait));
      return { ok: false, response: res };
    }
  }
  return { ok: true, current };
}

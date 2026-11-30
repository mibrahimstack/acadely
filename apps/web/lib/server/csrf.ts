import { safeEqual } from "@acadely/security";

/**
 * CSRF check for state-changing requests (docs/security.md §2, api-reference conventions):
 *  1. The Origin header must be our own origin (browsers always send it on POST/PATCH/DELETE).
 *  2. Double-submit: the x-acadely-csrf header must equal the acadely_csrf cookie.
 * Either failing → reject. Pure function so it can be unit-tested.
 */
export function verifyCsrf(input: {
  method: string;
  origin: string | null;
  appOrigin: string;
  headerToken: string | null;
  cookieToken: string | undefined;
}): boolean {
  if (["GET", "HEAD", "OPTIONS"].includes(input.method.toUpperCase())) return true;
  if (!input.origin || input.origin !== input.appOrigin) return false;
  if (!input.headerToken || !input.cookieToken) return false;
  return safeEqual(input.headerToken, input.cookieToken);
}

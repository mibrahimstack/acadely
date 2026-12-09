import "server-only";
import { redis } from "./redis";

export interface RateLimit {
  bucket: string;
  limit: number;
  windowSeconds: number;
}

/** Limits from docs/api-reference.md (per user or per IP). */
export const limits = {
  authStart: { bucket: "auth-start", limit: 20, windowSeconds: 60 },
  authCallback: { bucket: "auth-callback", limit: 20, windowSeconds: 60 },
  sync: { bucket: "sync", limit: 10, windowSeconds: 60 },
  analyze: { bucket: "analyze", limit: 10, windowSeconds: 60 },
  plan: { bucket: "plan", limit: 10, windowSeconds: 60 },
  assistant: { bucket: "assistant", limit: 20, windowSeconds: 60 },
  upload: { bucket: "upload", limit: 20, windowSeconds: 60 },
  general: { bucket: "general", limit: 120, windowSeconds: 60 },
} satisfies Record<string, RateLimit>;

/**
 * Fixed-window counter in Redis. Returns the seconds to wait when the limit is exceeded,
 * or 0 if allowed. If Redis is unreachable the request is allowed (fail open) so an
 * infrastructure outage doesn't lock every student out; /api/health reports Redis down.
 */
export async function checkRateLimit(rule: RateLimit, identity: string): Promise<number> {
  const window = Math.floor(Date.now() / 1000 / rule.windowSeconds);
  const key = `rl:${rule.bucket}:${identity}:${window}`;
  try {
    const count = await redis().incr(key);
    if (count === 1) await redis().expire(key, rule.windowSeconds);
    return count > rule.limit ? rule.windowSeconds : 0;
  } catch {
    return 0;
  }
}

/** Best-effort client IP for rate limiting (never stored or logged). */
export function clientIp(headers: Headers): string {
  return (
    headers.get("x-forwarded-for")?.split(",")[0]?.trim() || headers.get("x-real-ip") || "unknown"
  );
}

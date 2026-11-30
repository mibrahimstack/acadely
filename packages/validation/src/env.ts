import { z } from "zod";

/**
 * Environment shared by the TypeScript services (web + worker).
 * Parsed once at startup; a missing or malformed variable fails fast with the
 * variable *name* only (values are never echoed, since some are secrets).
 */
export const serverEnvSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  APP_URL: z.url().default("http://localhost:3000"),
  MONGODB_URI: z.string().min(1).default("mongodb://localhost:27017"),
  MONGODB_DB: z.string().min(1).default("acadely"),
  REDIS_URL: z.string().min(1).default("redis://localhost:6379"),
  AI_ENGINE_URL: z.url().default("http://localhost:8000"),
  AI_ENGINE_TOKEN: z.string().min(32, "AI_ENGINE_TOKEN must be at least 32 characters"),
  LOG_LEVEL: z.enum(["fatal", "error", "warn", "info", "debug", "trace"]).default("info"),
  // Google sign-in. Optional so the app still runs (with a clear "not configured" state)
  // before a Google Cloud project exists. Empty strings count as unset.
  GOOGLE_CLIENT_ID: z
    .string()
    .trim()
    .optional()
    .transform((v) => v || undefined),
  GOOGLE_CLIENT_SECRET: z
    .string()
    .trim()
    .optional()
    .transform((v) => v || undefined),
  // "v1:<base64 32 bytes>[,v0:...]". Required for sign-in (tokens are encrypted at rest).
  TOKEN_ENCRYPTION_KEYS: z
    .string()
    .trim()
    .optional()
    .transform((v) => v || undefined),
});

export type ServerEnv = z.infer<typeof serverEnvSchema>;

export class EnvValidationError extends Error {
  constructor(public readonly variables: string[]) {
    super(`Invalid or missing environment variables: ${variables.join(", ")}`);
    this.name = "EnvValidationError";
  }
}

export function parseServerEnv(source: Record<string, string | undefined>): ServerEnv {
  const result = serverEnvSchema.safeParse(source);
  if (!result.success) {
    const names = [...new Set(result.error.issues.map((i) => String(i.path[0] ?? "unknown")))];
    throw new EnvValidationError(names);
  }
  return result.data;
}

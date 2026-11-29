import "server-only";
import { parseServerEnv, type ServerEnv } from "@acadely/validation";

let cached: ServerEnv | undefined;

/** Validated server environment. Throws (variable names only) on first use if invalid. */
export function serverEnv(): ServerEnv {
  cached ??= parseServerEnv(process.env);
  return cached;
}

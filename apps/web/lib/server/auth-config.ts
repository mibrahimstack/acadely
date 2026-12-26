import "server-only";
import { createOAuthClient, type OAuthConfig } from "@acadely/google";
import { parseKeyring, type Keyring } from "@acadely/security";
import { EnvValidationError, type ServerEnv } from "@acadely/validation";
import { serverEnv } from "./env";
import { googleDepsFor, type GoogleAuthDeps } from "./auth-service";

export const CALLBACK_PATH = "/api/auth/google/callback";

export type AuthConfig =
  | { configured: true; oauth: OAuthConfig; keyring: Keyring; google: GoogleAuthDeps }
  | { configured: false; missing: string[] };

/**
 * Google sign-in configuration. When something is missing, sign-in is shown as
 * "not configured" (with the variable names) instead of failing at Google. That includes a
 * server with no environment at all, such as a public host that only serves the demo.
 */
export function authConfig(): AuthConfig {
  let env: ServerEnv;
  try {
    env = serverEnv();
  } catch (e) {
    if (e instanceof EnvValidationError) return { configured: false, missing: e.variables };
    throw e;
  }
  const missing = [
    !env.GOOGLE_CLIENT_ID && "GOOGLE_CLIENT_ID",
    !env.GOOGLE_CLIENT_SECRET && "GOOGLE_CLIENT_SECRET",
    !env.TOKEN_ENCRYPTION_KEYS && "TOKEN_ENCRYPTION_KEYS",
  ].filter((x): x is string => Boolean(x));
  if (missing.length) return { configured: false, missing };

  let keyring: Keyring;
  try {
    keyring = parseKeyring(env.TOKEN_ENCRYPTION_KEYS);
  } catch {
    return { configured: false, missing: ["TOKEN_ENCRYPTION_KEYS (invalid format)"] };
  }
  const oauth: OAuthConfig = {
    clientId: env.GOOGLE_CLIENT_ID!,
    clientSecret: env.GOOGLE_CLIENT_SECRET!,
    redirectUri: new URL(CALLBACK_PATH, env.APP_URL).toString(),
  };
  return {
    configured: true,
    oauth,
    keyring,
    google: googleDepsFor(createOAuthClient(oauth), oauth.clientId),
  };
}

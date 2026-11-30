import { CodeChallengeMethod, OAuth2Client } from "google-auth-library";
import { categorizeOAuthError, GoogleApiError } from "./errors";
import { parseGrantedScopes } from "./scopes";

/**
 * Google OAuth 2.0 / OpenID Connect for a confidential web client (docs/google-integration.md §1).
 * Protections: single-use `state` (CSRF), PKCE S256, OIDC `nonce` (ID-token replay), and
 * ID-token verification (signature, iss, aud, exp via google-auth-library).
 */

export interface OAuthConfig {
  clientId: string;
  clientSecret: string;
  redirectUri: string;
}

export function createOAuthClient(config: OAuthConfig): OAuth2Client {
  return new OAuth2Client({
    clientId: config.clientId,
    clientSecret: config.clientSecret,
    redirectUri: config.redirectUri,
  });
}

export async function createPkcePair(
  client: OAuth2Client,
): Promise<{ verifier: string; challenge: string }> {
  const { codeVerifier, codeChallenge } = await client.generateCodeVerifierAsync();
  if (!codeChallenge) throw new Error("PKCE challenge generation failed");
  return { verifier: codeVerifier, challenge: codeChallenge };
}

export interface AuthUrlOptions {
  scopes: readonly string[];
  state: string;
  nonce: string;
  codeChallenge: string;
  /** Pre-selects the account when reconnecting. A hint only, never trusted. */
  loginHint?: string;
  /** "consent" forces a new refresh token (Google only issues one on first consent). */
  forceConsent?: boolean;
}

export function buildAuthorizationUrl(client: OAuth2Client, opts: AuthUrlOptions): string {
  return client.generateAuthUrl({
    access_type: "offline", // needed for a refresh token (background sync)
    include_granted_scopes: true, // incremental authorization
    scope: [...opts.scopes],
    state: opts.state,
    nonce: opts.nonce,
    code_challenge_method: CodeChallengeMethod.S256,
    code_challenge: opts.codeChallenge,
    ...(opts.loginHint ? { login_hint: opts.loginHint } : {}),
    prompt: opts.forceConsent ? "consent select_account" : "select_account",
  });
}

export interface TokenSet {
  accessToken: string;
  /** Only present on first consent or with forced consent. */
  refreshToken: string | null;
  expiresAt: Date | null;
  idToken: string | null;
  /** What the student actually granted (may be fewer than requested). */
  grantedScopes: string[];
}

function toGoogleError(err: unknown, fallbackMessage: string): GoogleApiError {
  if (err instanceof GoogleApiError) return err;
  const e = err as { response?: { status?: number; data?: { error?: string } }; code?: string };
  const status = e.response?.status ?? null;
  const oauthCode = e.response?.data?.error;
  if (status === null) return new GoogleApiError("network", fallbackMessage);
  return new GoogleApiError(
    categorizeOAuthError(oauthCode),
    fallbackMessage,
    status,
    oauthCode ?? null,
  );
}

export async function exchangeCode(
  client: OAuth2Client,
  code: string,
  codeVerifier: string,
): Promise<TokenSet> {
  try {
    const { tokens } = await client.getToken({ code, codeVerifier });
    if (!tokens.access_token)
      throw new GoogleApiError("invalid_request", "Google returned no access token");
    return {
      accessToken: tokens.access_token,
      refreshToken: tokens.refresh_token ?? null,
      expiresAt: tokens.expiry_date ? new Date(tokens.expiry_date) : null,
      idToken: tokens.id_token ?? null,
      grantedScopes: parseGrantedScopes(tokens.scope),
    };
  } catch (err) {
    throw toGoogleError(err, "Authorization code exchange failed");
  }
}

export interface GoogleIdentity {
  sub: string; // stable Google account id (the identity key; never the email)
  email: string;
  emailVerified: boolean;
  name: string | null;
  picture: string | null;
  hostedDomain: string | null; // `hd` claim, from the signed token
}

/** Verifies signature, iss, aud and exp (library), then the nonce (here). */
export async function verifyIdentity(
  client: OAuth2Client,
  idToken: string,
  clientId: string,
  expectedNonce: string,
): Promise<GoogleIdentity> {
  let payload;
  try {
    payload = (await client.verifyIdToken({ idToken, audience: clientId })).getPayload();
  } catch {
    throw new GoogleApiError("unauthenticated", "ID token failed verification");
  }
  if (!payload) throw new GoogleApiError("unauthenticated", "ID token has no payload");
  if (payload.nonce !== expectedNonce)
    throw new GoogleApiError("unauthenticated", "ID token nonce mismatch");
  if (!payload.sub || !payload.email)
    throw new GoogleApiError("unauthenticated", "ID token is missing sub or email");
  return {
    sub: payload.sub,
    email: payload.email,
    emailVerified: payload.email_verified === true,
    name: payload.name ?? null,
    picture: payload.picture ?? null,
    hostedDomain: payload.hd ?? null,
  };
}

export async function refreshAccessToken(
  client: OAuth2Client,
  refreshToken: string,
): Promise<Pick<TokenSet, "accessToken" | "expiresAt" | "grantedScopes">> {
  try {
    client.setCredentials({ refresh_token: refreshToken });
    const { credentials } = await client.refreshAccessToken();
    if (!credentials.access_token)
      throw new GoogleApiError("invalid_request", "Refresh returned no access token");
    return {
      accessToken: credentials.access_token,
      expiresAt: credentials.expiry_date ? new Date(credentials.expiry_date) : null,
      grantedScopes: parseGrantedScopes(credentials.scope),
    };
  } catch (err) {
    throw toGoogleError(err, "Access token refresh failed");
  } finally {
    client.setCredentials({});
  }
}

/**
 * Revokes a token at Google. Revoking the refresh token also invalidates its access tokens.
 * Returns false (instead of throwing) when Google says the token is already invalid, since
 * the end state the student wants (no access) already holds.
 */
export async function revokeToken(client: OAuth2Client, token: string): Promise<boolean> {
  try {
    await client.revokeToken(token);
    return true;
  } catch (err) {
    const g = toGoogleError(err, "Token revocation failed");
    if (g.status === 400) return false;
    throw g;
  }
}

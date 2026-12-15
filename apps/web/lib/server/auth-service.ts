import {
  AccountConflictError,
  consumeOAuthState,
  createSession,
  findOrCreateUserForGoogle,
  getGoogleAccountCredentials,
  markAccountRevoked,
  recordAudit,
  saveOAuthState,
  upsertGoogleAccount,
  type OAuthPurpose,
} from "@acadely/database";
import {
  buildAuthorizationUrl,
  buildDrivePickerUrl,
  createPkcePair,
  exchangeCode,
  GMAIL_READONLY_SCOPE,
  GoogleApiError,
  revokeToken,
  SIGN_IN_REQUEST_SCOPES,
  SIGN_IN_SCOPES,
  verifyIdentity,
  type DrivePickerUrlOptions,
  type GoogleIdentity,
  type TokenSet,
} from "@acadely/google";
import { decrypt, encrypt, randomToken, type Keyring } from "@acadely/security";
import type { OAuth2Client } from "google-auth-library";
import type { Db, ObjectId } from "mongodb";

/**
 * Sign-in, callback and disconnect logic, kept free of Next.js request APIs so it can be
 * tested directly against MongoDB with Google calls injected.
 */

/** Google operations the flow needs. Injected so tests never call Google. */
export interface GoogleAuthDeps {
  createPkcePair(): Promise<{ verifier: string; challenge: string }>;
  authorizationUrl(opts: {
    state: string;
    nonce: string;
    codeChallenge: string;
    loginHint?: string;
    forceConsent?: boolean;
    scopes?: readonly string[];
  }): string;
  drivePickerUrl(opts: DrivePickerUrlOptions): string;
  exchangeCode(code: string, verifier: string): Promise<TokenSet>;
  verifyIdentity(idToken: string, nonce: string): Promise<GoogleIdentity>;
  revokeToken(token: string): Promise<boolean>;
}

export function googleDepsFor(client: OAuth2Client, clientId: string): GoogleAuthDeps {
  return {
    createPkcePair: () => createPkcePair(client),
    authorizationUrl: (o) =>
      buildAuthorizationUrl(client, { ...o, scopes: o.scopes ?? SIGN_IN_REQUEST_SCOPES }),
    drivePickerUrl: (o) => buildDrivePickerUrl(client, o),
    exchangeCode: (code, verifier) => exchangeCode(client, code, verifier),
    verifyIdentity: (idToken, nonce) => verifyIdentity(client, idToken, clientId, nonce),
    revokeToken: (token) => revokeToken(client, token),
  };
}

/** Errors shown on /signin. Values are also used in the ?error= query parameter. */
export type SignInError =
  | GoogleApiError["category"]
  | "state_invalid"
  | "email_unverified"
  | "account_mismatch"
  | "account_conflict"
  | "not_configured"
  | "too_many_requests";

const DEFAULT_RETURN = "/app/dashboard";

/**
 * Scopes requested for each purpose. Connecting Gmail asks only for identity plus Gmail;
 * `include_granted_scopes` keeps everything granted before (incremental authorization).
 */
export function scopesFor(purpose: OAuthPurpose): readonly string[] {
  return purpose === "connect_gmail"
    ? [...SIGN_IN_SCOPES, GMAIL_READONLY_SCOPE]
    : SIGN_IN_REQUEST_SCOPES;
}

/** Only same-site app paths are allowed as return targets (no open redirects). */
export function safeReturnTo(value: string | null | undefined): string {
  if (!value || !value.startsWith("/app/") || value.startsWith("//") || value.includes("\\"))
    return DEFAULT_RETURN;
  return value;
}

export async function startSignIn(args: {
  db: Db;
  keyring: Keyring;
  google: GoogleAuthDeps;
  purpose: OAuthPurpose;
  userId: ObjectId | null;
  loginHint?: string;
  returnTo?: string | null;
  forceConsent?: boolean;
}): Promise<{ url: string; browserBinding: string }> {
  const state = randomToken();
  const nonce = randomToken();
  const browserBinding = randomToken();
  const pkce = await args.google.createPkcePair();
  await saveOAuthState(args.db, {
    state,
    nonce,
    browserBinding,
    codeVerifierEnc: encrypt(pkce.verifier, args.keyring),
    purpose: args.purpose,
    userId: args.userId,
    returnTo: safeReturnTo(args.returnTo),
  });
  const url = args.google.authorizationUrl({
    state,
    nonce,
    codeChallenge: pkce.challenge,
    ...(args.loginHint ? { loginHint: args.loginHint } : {}),
    ...(args.forceConsent ? { forceConsent: true } : {}),
    scopes: scopesFor(args.purpose),
  });
  return { url, browserBinding };
}

export type CallbackResult =
  | {
      ok: true;
      userId: ObjectId;
      sessionToken: string;
      sessionExpiresAt: Date;
      returnTo: string;
      newUser: boolean;
    }
  | { ok: false; error: SignInError; purpose?: OAuthPurpose };

export async function completeSignIn(args: {
  db: Db;
  keyring: Keyring;
  google: GoogleAuthDeps;
  query: { code: string | null; state: string | null; error: string | null };
  browserBinding: string | undefined;
  userAgent: string | null;
  /** Called after a successful connection (e.g. enqueue a course sync). Failures don't fail sign-in. */
  onConnected?: (userId: ObjectId, purpose: OAuthPurpose) => Promise<void>;
}): Promise<CallbackResult> {
  const { db, keyring, google, query } = args;
  // Consume the state first, even on Google errors, so it can't be reused.
  const saved = query.state ? await consumeOAuthState(db, query.state, args.browserBinding) : null;
  if (query.error)
    return {
      ok: false,
      error: query.error === "access_denied" ? "access_denied" : "invalid_request",
      ...(saved ? { purpose: saved.purpose } : {}),
    };
  // File picking has its own handler (drive-pick.ts) and must never sign anyone in.
  if (!query.code || !saved || saved.purpose === "pick_drive")
    return { ok: false, error: "state_invalid" };

  try {
    const tokens = await google.exchangeCode(query.code, decrypt(saved.codeVerifierEnc, keyring));
    if (!tokens.idToken) return { ok: false, error: "unauthenticated" };
    const identity = await google.verifyIdentity(tokens.idToken, saved.nonce);
    if (!identity.emailVerified) return { ok: false, error: "email_unverified" };

    const { user, created } = await findOrCreateUserForGoogle(db, identity);
    // Reconnecting or connecting Gmail must come back as the same Google account.
    if (saved.purpose !== "signin" && (!saved.userId || !saved.userId.equals(user._id))) {
      return { ok: false, error: "account_mismatch", purpose: saved.purpose };
    }
    await upsertGoogleAccount(db, {
      userId: user._id,
      sub: identity.sub,
      email: identity.email,
      hostedDomain: identity.hostedDomain,
      accessToken: encrypt(tokens.accessToken, keyring),
      refreshToken: tokens.refreshToken ? encrypt(tokens.refreshToken, keyring) : null,
      expiresAt: tokens.expiresAt,
      grantedScopes: tokens.grantedScopes,
    });
    const session = await createSession(db, user._id, args.userAgent);
    await recordAudit(db, {
      userId: user._id,
      action:
        saved.purpose === "connect_gmail"
          ? "auth.gmail_connected"
          : saved.purpose === "reconnect"
            ? "auth.reconnected"
            : "auth.signed_in",
      actor: "student",
      metadata: {
        newUser: created,
        scopesGranted: tokens.grantedScopes.length,
        ...(saved.purpose === "connect_gmail"
          ? { gmailGranted: tokens.grantedScopes.includes(GMAIL_READONLY_SCOPE) }
          : {}),
      },
    });
    if (args.onConnected) {
      await args.onConnected(user._id, saved.purpose).catch(() => undefined);
    }
    return {
      ok: true,
      userId: user._id,
      sessionToken: session.token,
      sessionExpiresAt: session.expiresAt,
      returnTo: saved.returnTo,
      newUser: created,
    };
  } catch (err) {
    if (err instanceof GoogleApiError)
      return { ok: false, error: err.category, purpose: saved.purpose };
    if (err instanceof AccountConflictError)
      return { ok: false, error: "account_conflict", purpose: saved.purpose };
    throw err;
  }
}

export type DisconnectResult =
  { ok: true; revokedAtGoogle: boolean } | { ok: false; error: SignInError };

/**
 * Revokes Google access, then deletes stored tokens. If Google can't be reached, nothing is
 * deleted and the student is told to retry, so the grant is never left half-removed.
 */
export async function disconnectGoogle(args: {
  db: Db;
  keyring: Keyring;
  google: GoogleAuthDeps;
  userId: ObjectId;
}): Promise<DisconnectResult> {
  const account = await getGoogleAccountCredentials(args.db, args.userId);
  if (!account || account.connectionStatus === "revoked")
    return { ok: true, revokedAtGoogle: false };
  const stored = account.encryptedRefreshToken ?? account.encryptedAccessToken;
  let revokedAtGoogle = false;
  if (stored) {
    try {
      revokedAtGoogle = await args.google.revokeToken(decrypt(stored, args.keyring));
    } catch (err) {
      if (err instanceof GoogleApiError) return { ok: false, error: err.category };
      throw err;
    }
  }
  await markAccountRevoked(args.db, args.userId, account._id);
  await recordAudit(args.db, {
    userId: args.userId,
    action: "auth.disconnected",
    actor: "student",
    relatedEntityId: account._id,
    metadata: { revokedAtGoogle },
  });
  return { ok: true, revokedAtGoogle };
}

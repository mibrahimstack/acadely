import { sha256 } from "@acadely/security";
import { ObjectId, type Db } from "mongodb";
import type { EncryptedField, OAuthPurpose, OAuthStateDoc } from "../types";

export const OAUTH_STATE_TTL_MS = 10 * 60_000;

export interface NewOAuthState {
  state: string;
  browserBinding: string;
  nonce: string;
  codeVerifierEnc: EncryptedField;
  purpose: OAuthPurpose;
  userId: ObjectId | null;
  returnTo: string;
  assignmentId?: ObjectId;
}

export async function saveOAuthState(db: Db, s: NewOAuthState, now = new Date()): Promise<void> {
  await db.collection<OAuthStateDoc>("oauthStates").insertOne({
    _id: new ObjectId(),
    stateHash: sha256(s.state),
    browserBindingHash: sha256(s.browserBinding),
    nonce: s.nonce,
    codeVerifierEnc: s.codeVerifierEnc,
    purpose: s.purpose,
    userId: s.userId,
    returnTo: s.returnTo,
    ...(s.assignmentId ? { assignmentId: s.assignmentId } : {}),
    createdAt: now,
  });
}

/**
 * What a state was created for, without using it up. Only decides which flow handles the
 * callback; that flow then consumes the state with all its checks.
 */
export async function peekOAuthPurpose(db: Db, state: string): Promise<OAuthPurpose | null> {
  const doc = await db
    .collection<OAuthStateDoc>("oauthStates")
    .findOne({ stateHash: sha256(state) }, { projection: { purpose: 1 } });
  return doc?.purpose ?? null;
}

/**
 * Atomically fetches and deletes a state (single use: a replayed callback finds nothing).
 * Returns null if unknown, expired, or not created in this browser.
 */
export async function consumeOAuthState(
  db: Db,
  state: string,
  browserBinding: string | undefined,
  now = new Date(),
): Promise<OAuthStateDoc | null> {
  const doc = await db
    .collection<OAuthStateDoc>("oauthStates")
    .findOneAndDelete({ stateHash: sha256(state) });
  if (!doc) return null;
  if (now.getTime() - doc.createdAt.getTime() > OAUTH_STATE_TTL_MS) return null;
  if (!browserBinding || sha256(browserBinding) !== doc.browserBindingHash) return null;
  return doc;
}

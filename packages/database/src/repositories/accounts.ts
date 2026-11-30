import { ObjectId, type Db } from "mongodb";
import type { ConnectedAccountDoc, EncryptedField, PublicConnectedAccount } from "../types";

const accounts = (db: Db) => db.collection<ConnectedAccountDoc>("connectedAccounts");

/** Projection that strips token material. Use for anything that may reach a client. */
export const publicAccountProjection = {
  encryptedAccessToken: 0,
  encryptedRefreshToken: 0,
} as const;

export interface GoogleAccountUpsert {
  userId: ObjectId;
  sub: string;
  email: string;
  hostedDomain: string | null;
  accessToken: EncryptedField;
  /** Google only sends a refresh token on first consent; null keeps the stored one. */
  refreshToken: EncryptedField | null;
  expiresAt: Date | null;
  grantedScopes: string[];
}

export async function upsertGoogleAccount(
  db: Db,
  a: GoogleAccountUpsert,
  now = new Date(),
): Promise<ObjectId> {
  const existing = await accounts(db).findOne(
    { provider: "google", providerAccountId: a.sub },
    { projection: { _id: 1, userId: 1, encryptedRefreshToken: 1 } },
  );
  if (existing && !existing.userId.equals(a.userId)) {
    // Never move a Google account between Acadely users.
    throw new Error("Google account is linked to a different user");
  }
  const refresh = a.refreshToken ?? existing?.encryptedRefreshToken ?? null;
  const set = {
    userId: a.userId,
    provider: "google" as const,
    providerAccountId: a.sub,
    email: a.email,
    hostedDomain: a.hostedDomain,
    encryptedAccessToken: a.accessToken,
    encryptedRefreshToken: refresh,
    grantedScopes: a.grantedScopes,
    expiresAt: a.expiresAt,
    // Without a refresh token background sync can't work, so the student must reconnect.
    connectionStatus: refresh ? ("active" as const) : ("needs_reauth" as const),
    lastErrorCategory: refresh ? null : "no_refresh_token",
    updatedAt: now,
  };
  const res = await accounts(db).findOneAndUpdate(
    { provider: "google", providerAccountId: a.sub },
    { $set: set, $setOnInsert: { _id: new ObjectId(), connectedAt: now } },
    { upsert: true, returnDocument: "after", projection: { _id: 1 } },
  );
  // upsert + returnDocument "after" always yields a document.
  if (!res) throw new Error("Account upsert returned no document");
  return res._id;
}

export function getGoogleAccount(db: Db, userId: ObjectId): Promise<PublicConnectedAccount | null> {
  return accounts(db).findOne(
    { userId, provider: "google" },
    { projection: publicAccountProjection },
  );
}

/**
 * Server-only: returns encrypted token material. The explicit name makes every use easy to
 * audit; never pass the result to a response or a log.
 */
export function getGoogleAccountCredentials(
  db: Db,
  userId: ObjectId,
): Promise<ConnectedAccountDoc | null> {
  return accounts(db).findOne({ userId, provider: "google" });
}

export async function updateAccessToken(
  db: Db,
  userId: ObjectId,
  accountId: ObjectId,
  accessToken: EncryptedField,
  expiresAt: Date | null,
  grantedScopes: string[] | null,
  now = new Date(),
): Promise<void> {
  await accounts(db).updateOne(
    { _id: accountId, userId },
    {
      $set: {
        encryptedAccessToken: accessToken,
        expiresAt,
        ...(grantedScopes && grantedScopes.length ? { grantedScopes } : {}),
        connectionStatus: "active",
        lastErrorCategory: null,
        updatedAt: now,
      },
    },
  );
}

export async function markAccountStatus(
  db: Db,
  userId: ObjectId,
  accountId: ObjectId,
  status: "needs_reauth" | "error",
  errorCategory: string,
  now = new Date(),
): Promise<void> {
  await accounts(db).updateOne(
    { _id: accountId, userId },
    { $set: { connectionStatus: status, lastErrorCategory: errorCategory, updatedAt: now } },
  );
}

/** After revocation at Google: token material is deleted, the record kept as "revoked". */
export async function markAccountRevoked(
  db: Db,
  userId: ObjectId,
  accountId: ObjectId,
  now = new Date(),
): Promise<void> {
  await accounts(db).updateOne(
    { _id: accountId, userId },
    {
      $set: {
        connectionStatus: "revoked",
        encryptedAccessToken: null,
        encryptedRefreshToken: null,
        expiresAt: null,
        grantedScopes: [],
        lastErrorCategory: null,
        updatedAt: now,
      },
    },
  );
}

import { ObjectId, type Db } from "mongodb";
import type { ConnectedAccountDoc, UserDoc, UserPreferences } from "../types";

export const defaultPreferences: UserPreferences = {
  notifications: { browser: false, email: false, reminderLeadHours: 24, dailySummary: true },
  ai: { provider: "ollama", model: "granite4.2:3b" },
};

export interface GoogleProfile {
  sub: string;
  email: string;
  name: string | null;
  picture: string | null;
}

/**
 * Resolves the user for a Google identity. The identity key is the Google `sub` (via the
 * connected account), never the email, which can change. Profile fields are refreshed.
 */
export async function findOrCreateUserForGoogle(
  db: Db,
  profile: GoogleProfile,
  now = new Date(),
): Promise<{ user: UserDoc; created: boolean }> {
  const users = db.collection<UserDoc>("users");
  const account = await db
    .collection<ConnectedAccountDoc>("connectedAccounts")
    .findOne({ provider: "google", providerAccountId: profile.sub }, { projection: { userId: 1 } });

  if (account) {
    const user = await users.findOneAndUpdate(
      { _id: account.userId },
      {
        $set: {
          email: profile.email,
          name: profile.name ?? profile.email,
          profileImage: profile.picture,
          updatedAt: now,
        },
      },
      { returnDocument: "after" },
    );
    if (user) return { user, created: false };
  }

  const user: UserDoc = {
    _id: new ObjectId(),
    name: profile.name ?? profile.email,
    email: profile.email,
    profileImage: profile.picture,
    timezone: null,
    preferences: defaultPreferences,
    createdAt: now,
    updatedAt: now,
  };
  try {
    await users.insertOne(user);
  } catch (err) {
    // Same email, different Google account (e.g. a deleted account whose address was
    // re-registered). Linking by email would allow account takeover, so refuse.
    if ((err as { code?: number }).code === 11000) throw new AccountConflictError();
    throw err;
  }
  return { user, created: true };
}

export class AccountConflictError extends Error {
  constructor() {
    super("An Acadely account with this email is linked to a different Google account");
    this.name = "AccountConflictError";
  }
}

export function getUser(db: Db, userId: ObjectId): Promise<UserDoc | null> {
  return db.collection<UserDoc>("users").findOne({ _id: userId });
}

export async function updateUserSettings(
  db: Db,
  userId: ObjectId,
  patch: { name?: string; timezone?: string; preferences?: UserPreferences },
  now = new Date(),
): Promise<UserDoc | null> {
  return db
    .collection<UserDoc>("users")
    .findOneAndUpdate(
      { _id: userId },
      { $set: { ...patch, updatedAt: now } },
      { returnDocument: "after" },
    );
}

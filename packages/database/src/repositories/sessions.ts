import { randomToken, sha256 } from "@acadely/security";
import { ObjectId, type Db } from "mongodb";
import type { SessionDoc } from "../types";

const DAY_MS = 86_400_000;
export const SESSION_IDLE_MS = 7 * DAY_MS;
export const SESSION_ABSOLUTE_MS = 30 * DAY_MS;
/** lastSeenAt is written at most this often, to avoid a DB write per request. */
const TOUCH_INTERVAL_MS = 5 * 60_000;

/** Creates a session. Returns the raw token for the cookie; only its hash is stored. */
export async function createSession(
  db: Db,
  userId: ObjectId,
  userAgent: string | null,
  now = new Date(),
): Promise<{ token: string; expiresAt: Date }> {
  const token = randomToken();
  const absoluteExpiresAt = new Date(now.getTime() + SESSION_ABSOLUTE_MS);
  const expiresAt = new Date(
    Math.min(now.getTime() + SESSION_IDLE_MS, absoluteExpiresAt.getTime()),
  );
  await db.collection<SessionDoc>("sessions").insertOne({
    _id: new ObjectId(),
    userId,
    sessionHash: sha256(token),
    createdAt: now,
    lastSeenAt: now,
    expiresAt,
    absoluteExpiresAt,
    userAgent: userAgent?.slice(0, 200) ?? null,
  });
  return { token, expiresAt };
}

/** Looks up a live session by raw token and slides its idle expiry. Expired → null. */
export async function findSession(
  db: Db,
  token: string,
  now = new Date(),
): Promise<SessionDoc | null> {
  const sessions = db.collection<SessionDoc>("sessions");
  const session = await sessions.findOne({ sessionHash: sha256(token) });
  // The TTL index deletes expired sessions only periodically, so check explicitly.
  if (!session || session.expiresAt <= now) return null;

  if (now.getTime() - session.lastSeenAt.getTime() > TOUCH_INTERVAL_MS) {
    const expiresAt = new Date(
      Math.min(now.getTime() + SESSION_IDLE_MS, session.absoluteExpiresAt.getTime()),
    );
    await sessions.updateOne({ _id: session._id }, { $set: { lastSeenAt: now, expiresAt } });
    return { ...session, lastSeenAt: now, expiresAt };
  }
  return session;
}

export async function deleteSession(db: Db, token: string): Promise<void> {
  await db.collection<SessionDoc>("sessions").deleteOne({ sessionHash: sha256(token) });
}

export async function deleteUserSessions(db: Db, userId: ObjectId): Promise<number> {
  return (await db.collection<SessionDoc>("sessions").deleteMany({ userId })).deletedCount;
}

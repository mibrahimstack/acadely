import { ObjectId, type Db } from "mongodb";
import type { NotificationDoc, NotificationTypeValue, UserDoc } from "../types";

const notifications = (db: Db) => db.collection<NotificationDoc>("notifications");

export const MAX_NOTIFICATIONS_LISTED = 50;

/**
 * Creates a notification unless one with the same idempotency key already exists for this
 * student. The unique index `{ userId, idempotencyKey }` makes this safe under concurrent
 * and replayed jobs: exactly one insert wins, every other attempt returns false.
 */
export async function createNotification(
  db: Db,
  n: {
    userId: ObjectId;
    type: NotificationTypeValue;
    title: string;
    message: string;
    relatedEntityId: ObjectId | null;
    idempotencyKey: string;
  },
  now = new Date(),
): Promise<boolean> {
  try {
    await notifications(db).insertOne({
      _id: new ObjectId(),
      ...n,
      channels: [{ channel: "in_app", status: "delivered", sentAt: now }],
      readAt: null,
      createdAt: now,
    });
    return true;
  } catch (err) {
    if ((err as { code?: number }).code === 11000) return false;
    throw err;
  }
}

/** Newest first. */
export function listNotifications(
  db: Db,
  userId: ObjectId,
  opts: { unreadOnly?: boolean; limit?: number } = {},
): Promise<NotificationDoc[]> {
  return notifications(db)
    .find({ userId, ...(opts.unreadOnly ? { readAt: null } : {}) })
    .sort({ createdAt: -1, _id: -1 })
    .limit(Math.min(opts.limit ?? MAX_NOTIFICATIONS_LISTED, MAX_NOTIFICATIONS_LISTED))
    .toArray();
}

export function countUnreadNotifications(db: Db, userId: ObjectId): Promise<number> {
  return notifications(db).countDocuments({ userId, readAt: null });
}

/** Returns false when the notification doesn't exist or belongs to someone else. */
export async function markNotificationRead(
  db: Db,
  userId: ObjectId,
  id: ObjectId,
  now = new Date(),
): Promise<boolean> {
  const res = await notifications(db).updateOne({ _id: id, userId }, [
    { $set: { readAt: { $ifNull: ["$readAt", now] } } },
  ]);
  return res.matchedCount === 1;
}

export async function markAllNotificationsRead(
  db: Db,
  userId: ObjectId,
  now = new Date(),
): Promise<number> {
  const res = await notifications(db).updateMany(
    { userId, readAt: null },
    { $set: { readAt: now } },
  );
  return res.modifiedCount;
}

/**
 * Records the zone the student's browser reports, for background jobs (reminders for
 * date-only deadlines and daily summaries need the student's calendar day).
 * Writes only when it changed.
 */
export async function setDetectedTimezone(
  db: Db,
  userId: ObjectId,
  timezone: string,
  now = new Date(),
): Promise<boolean> {
  const res = await db
    .collection<UserDoc>("users")
    .updateOne(
      { _id: userId, detectedTimezone: { $ne: timezone } },
      { $set: { detectedTimezone: timezone, updatedAt: now } },
    );
  return res.modifiedCount === 1;
}

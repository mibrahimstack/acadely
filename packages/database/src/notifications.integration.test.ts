import { ObjectId, type Db } from "mongodb";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { closeMongo, getDb } from "./client";
import {
  countUnreadNotifications,
  createNotification,
  listNotifications,
  markAllNotificationsRead,
  markNotificationRead,
  setDetectedTimezone,
} from "./repositories/notifications";
import { findOrCreateUserForGoogle, getUser } from "./repositories/users";
import { ensureDatabase } from "./setup";

/** Real MongoDB only (MONGODB_INTEGRATION=1). Throwaway database. */
const enabled = process.env.MONGODB_INTEGRATION === "1";

describe.skipIf(!enabled)("notification storage (real MongoDB)", () => {
  let db: Db;
  beforeAll(async () => {
    db = await getDb(
      process.env.MONGODB_URI ?? "mongodb://localhost:27017",
      `acadely_notifications_test_${Date.now()}`,
    );
    await ensureDatabase(db);
  });
  afterAll(async () => {
    await db.dropDatabase();
    await closeMongo();
  });

  const n = (userId: ObjectId, key: string) => ({
    userId,
    type: "deadline_reminder" as const,
    title: "Reminder",
    message: "Due soon.",
    relatedEntityId: null,
    idempotencyKey: key,
  });

  it("creates each key once, even when 20 writers race", async () => {
    const userId = new ObjectId();
    const results = await Promise.all(
      Array.from({ length: 20 }, () => createNotification(db, n(userId, "k1"))),
    );
    expect(results.filter(Boolean)).toHaveLength(1);
    expect(await db.collection("notifications").countDocuments({ userId })).toBe(1);
    // The same key for another student is a different notification.
    expect(await createNotification(db, n(new ObjectId(), "k1"))).toBe(true);
  });

  it("lists newest first, and read state is private to the owner", async () => {
    const userId = new ObjectId();
    const other = new ObjectId();
    await createNotification(db, n(userId, "a"), new Date("2027-01-01T00:00:00Z"));
    await createNotification(db, n(userId, "b"), new Date("2027-01-02T00:00:00Z"));
    await createNotification(db, n(other, "c"));
    const list = await listNotifications(db, userId);
    const newest = list[0];
    if (!newest) throw new Error("expected notifications");
    expect(list.map((x) => x.idempotencyKey)).toEqual(["b", "a"]);
    expect(list[0]?.channels).toEqual([
      { channel: "in_app", status: "delivered", sentAt: new Date("2027-01-02T00:00:00Z") },
    ]);

    // Another student can't mark it read.
    expect(await markNotificationRead(db, other, newest._id)).toBe(false);
    expect(await countUnreadNotifications(db, userId)).toBe(2);

    const first = new Date("2027-01-03T00:00:00Z");
    expect(await markNotificationRead(db, userId, newest._id, first)).toBe(true);
    // Marking again keeps the first read time.
    expect(await markNotificationRead(db, userId, newest._id, new Date())).toBe(true);
    const [b] = await listNotifications(db, userId);
    expect(b?.readAt).toEqual(first);
    expect(await listNotifications(db, userId, { unreadOnly: true })).toHaveLength(1);

    expect(await markAllNotificationsRead(db, userId)).toBe(1);
    expect(await countUnreadNotifications(db, userId)).toBe(0);
    expect(await countUnreadNotifications(db, other)).toBe(1);
  });

  it("records the browser's zone only when it changes", async () => {
    const { user } = await findOrCreateUserForGoogle(db, {
      sub: "tz-1",
      email: "tz1@uni.edu",
      name: null,
      picture: null,
    });
    expect(await setDetectedTimezone(db, user._id, "Asia/Karachi")).toBe(true);
    expect(await setDetectedTimezone(db, user._id, "Asia/Karachi")).toBe(false);
    expect((await getUser(db, user._id))?.detectedTimezone).toBe("Asia/Karachi");
    // A zone chosen in Settings is a separate field and is not touched.
    expect((await getUser(db, user._id))?.timezone).toBeNull();
  });
});

import { ObjectId, type Db } from "mongodb";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { closeMongo, getDb } from "./client";
import { ensureDatabase } from "./setup";

/**
 * Runs against a real MongoDB only when MONGODB_INTEGRATION=1 (CI integration job, or
 * locally once `docker compose up -d` is running). Uses a throwaway database.
 */
const enabled = process.env.MONGODB_INTEGRATION === "1";
const uri = process.env.MONGODB_URI ?? "mongodb://localhost:27017";
const dbName = `acadely_test_${Date.now()}`;

describe.skipIf(!enabled)("ensureDatabase (real MongoDB)", () => {
  let db: Db;

  beforeAll(async () => {
    db = await getDb(uri, dbName);
    await ensureDatabase(db);
  });

  afterAll(async () => {
    await db.dropDatabase();
    await closeMongo();
  });

  it("is idempotent", async () => {
    const second = await ensureDatabase(db);
    expect(second.created).toEqual([]);
  });

  it("rejects a user-scoped document without userId", async () => {
    await expect(
      db.collection("assignments").insertOne({
        courseId: new ObjectId(),
        provider: "google_classroom",
        providerAssignmentId: "1",
        title: "x",
      }),
    ).rejects.toThrow(/validation/i);
  });

  it("rejects a duplicate notification idempotency key", async () => {
    const doc = () => ({
      userId: new ObjectId("000000000000000000000001"),
      type: "deadline_reminder",
      title: "Due soon",
      idempotencyKey: "deadline_reminder:a1:2026-12-01T10:00:00Z:24h",
      createdAt: new Date(),
    });
    await db.collection("notifications").insertOne(doc());
    await expect(db.collection("notifications").insertOne(doc())).rejects.toThrow(/duplicate key/i);
  });
});

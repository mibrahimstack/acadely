import {
  closeMongo,
  ensureDatabase,
  findOrCreateUserForGoogle,
  getDb,
  markAccountRevoked,
  upsertGoogleAccount,
} from "@acadely/database";
import { encrypt, generateKeyEntry, parseKeyring } from "@acadely/security";
import type { Db, ObjectId } from "mongodb";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { scheduleSyncs } from "./schedule-syncs";

const enabled = process.env.MONGODB_INTEGRATION === "1";
const keyring = parseKeyring(generateKeyEntry("v1"));

describe.skipIf(!enabled)("scheduled syncs (real MongoDB)", () => {
  let db: Db;
  beforeAll(async () => {
    db = await getDb(
      process.env.MONGODB_URI ?? "mongodb://localhost:27017",
      `acadely_sched_test_${Date.now()}`,
    );
    await ensureDatabase(db);
  });
  afterAll(async () => {
    await db.dropDatabase();
    await closeMongo();
  });

  async function account(sub: string, refresh: boolean) {
    const { user } = await findOrCreateUserForGoogle(db, {
      sub,
      email: `${sub}@uni.edu`,
      name: null,
      picture: null,
    });
    const id = await upsertGoogleAccount(db, {
      userId: user._id,
      sub,
      email: `${sub}@uni.edu`,
      hostedDomain: null,
      accessToken: encrypt("a", keyring),
      refreshToken: refresh ? encrypt("r", keyring) : null,
      expiresAt: null,
      grantedScopes: [],
    });
    return { userId: user._id, accountId: id };
  }

  it("enqueues only accounts that can sync in the background", async () => {
    const active = await account("active", true);
    await account("no-refresh", false); // needs_reauth: can't sync without a refresh token
    const revoked = await account("revoked", true);
    await markAccountRevoked(db, revoked.userId, revoked.accountId);

    const enqueued: ObjectId[] = [];
    const r = await scheduleSyncs(db, async (id) => void enqueued.push(id));
    expect(r).toEqual({ accounts: 1, enqueued: 1, failed: 0 });
    expect(enqueued[0]?.equals(active.userId)).toBe(true);
  });

  it("keeps going when one enqueue fails", async () => {
    await account("second-active", true);
    let calls = 0;
    const r = await scheduleSyncs(db, async () => {
      calls += 1;
      if (calls === 1) throw new Error("redis down");
    });
    expect(r.failed).toBe(1);
    expect(r.enqueued).toBe(r.accounts - 1);
  });
});

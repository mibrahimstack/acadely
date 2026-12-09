import { ObjectId, type Db } from "mongodb";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { closeMongo, getDb } from "./client";
import {
  addMessage,
  createConversation,
  deleteConversation,
  getConversation,
  listConversations,
  listMessages,
  type NewMessage,
} from "./repositories/assistant";
import { getSourceChunk, hasIndexedSources, replaceSourceChunks } from "./repositories/chunks";
import { ensureDatabase } from "./setup";

/** Real MongoDB only (MONGODB_INTEGRATION=1). Throwaway database. */
const enabled = process.env.MONGODB_INTEGRATION === "1";

describe.skipIf(!enabled)("assistant storage (real MongoDB)", () => {
  let db: Db;
  beforeAll(async () => {
    db = await getDb(
      process.env.MONGODB_URI ?? "mongodb://localhost:27017",
      `acadely_assistant_test_${Date.now()}`,
    );
    await ensureDatabase(db);
  });
  afterAll(async () => {
    await db.dropDatabase();
    await closeMongo();
  });

  const message = (userId: ObjectId, conversationId: ObjectId, text: string): NewMessage => ({
    userId,
    conversationId,
    role: "student",
    text,
    status: null,
    segments: [],
    error: null,
    model: null,
    embeddingModel: null,
    promptVersion: null,
    durationMs: null,
  });

  it("keeps conversations private, ordered, and deletes their messages", async () => {
    const userId = new ObjectId();
    const other = new ObjectId();
    const long = `When is the quiz ${"and what does it cover ".repeat(10)}`;
    const c = await createConversation(db, userId, null, long, new Date("2026-12-01T10:00:00Z"));
    expect(c.title.length).toBeLessThanOrEqual(80);
    expect(c.title.endsWith("…")).toBe(true);
    const d = await createConversation(
      db,
      userId,
      null,
      "Second",
      new Date("2026-12-02T10:00:00Z"),
    );
    await addMessage(db, message(userId, c._id, "first"), new Date("2026-12-03T10:00:00Z"));
    await addMessage(db, message(userId, c._id, "second"), new Date("2026-12-03T10:01:00Z"));

    // A new message moves the conversation to the top.
    expect((await listConversations(db, userId)).map((x) => x._id)).toEqual([c._id, d._id]);
    expect((await listMessages(db, userId, c._id)).map((m) => m.text)).toEqual(["first", "second"]);
    expect(await getConversation(db, other, c._id)).toBeNull();
    expect(await listMessages(db, other, c._id)).toEqual([]);
    expect(await deleteConversation(db, other, c._id)).toBe(false);

    expect(await deleteConversation(db, userId, c._id)).toBe(true);
    expect(await db.collection("messages").countDocuments({ conversationId: c._id })).toBe(0);
  });

  it("stores a source's chunks and replaces them on re-index", async () => {
    const userId = new ObjectId();
    const sourceId = new ObjectId();
    const input = {
      userId,
      courseId: null,
      assignmentId: null,
      sourceType: "course_post" as const,
      sourceId,
      sourceHash: "h1",
      label: "Announcement",
      embeddingModel: "embed-test",
      chunks: [{ index: 0, text: "Quiz on Friday.", charStart: 0, charEnd: 15, page: null }],
    };
    expect(await hasIndexedSources(db, userId)).toBe(false);
    await replaceSourceChunks(db, input);
    await replaceSourceChunks(db, {
      ...input,
      sourceHash: "h2",
      chunks: [{ index: 0, text: "Quiz on Monday.", charStart: 0, charEnd: 15, page: null }],
    });
    const chunk = await getSourceChunk(db, userId, "course_post", sourceId, 0);
    expect(chunk).toMatchObject({ text: "Quiz on Monday.", sourceHash: "h2" });
    expect(await getSourceChunk(db, new ObjectId(), "course_post", sourceId, 0)).toBeNull();
    expect(await hasIndexedSources(db, userId)).toBe(true);
  });
});

import type { IndexSourceRequest, IndexSourceResult } from "@acadely/ai-client";
import { closeMongo, ensureDatabase, getDb } from "@acadely/database";
import { ObjectId, type Db } from "mongodb";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { runIndexSources, type IndexDeps } from "./index-sources";

/** Real MongoDB (MONGODB_INTEGRATION=1) with a fake AI engine that chunks by paragraph. */
const enabled = process.env.MONGODB_INTEGRATION === "1";

function fakeChunks(req: IndexSourceRequest): IndexSourceResult {
  const chunks: IndexSourceResult["chunks"] = [];
  let pos = 0;
  for (const part of req.text.split("\n\n")) {
    const start = req.text.indexOf(part, pos);
    chunks.push({
      index: chunks.length,
      text: part,
      char_start: start,
      char_end: start + part.length,
      page: null,
    });
    pos = start + part.length;
  }
  return { embedding_model: "embed-test", chunks };
}

describe.skipIf(!enabled)("indexing a user's sources (real MongoDB, fake AI engine)", () => {
  let db: Db;
  beforeAll(async () => {
    db = await getDb(
      process.env.MONGODB_URI ?? "mongodb://localhost:27017",
      `acadely_index_test_${Date.now()}`,
    );
    await ensureDatabase(db);
  });
  afterAll(async () => {
    await db.dropDatabase();
    await closeMongo();
  });

  function engine(model: string | null = "embed-test") {
    const indexed: IndexSourceRequest[] = [];
    const removed: string[] = [];
    const deps: IndexDeps = {
      db,
      info: () => Promise.resolve({ embedding_model: model }),
      index: (req) => {
        indexed.push(req);
        return Promise.resolve(fakeChunks(req));
      },
      remove: (_userId, sourceId) => {
        removed.push(sourceId);
        return Promise.resolve();
      },
    };
    return { deps, indexed, removed };
  }

  async function seed() {
    const userId = new ObjectId();
    const courseId = new ObjectId();
    const assignmentId = new ObjectId();
    await db.collection("assignments").insertOne({
      _id: assignmentId,
      userId,
      courseId,
      provider: "google_classroom",
      providerAssignmentId: `w-${assignmentId.toHexString()}`,
      title: "Design project",
      originalDescription: "Submit a report.\n\nInclude a diagram.",
      sourceStatus: "available",
    });
    const postId = new ObjectId();
    await db.collection("coursePosts").insertMany([
      {
        _id: postId,
        userId,
        courseId,
        kind: "announcement",
        providerPostId: `a-${postId.toHexString()}`,
        contentHash: "h1",
        title: null,
        text: "Quiz moved to Friday.",
        providerCreatedAt: "2026-12-01T09:00:00Z",
        sourceStatus: "available",
      },
      // Title only: not indexed.
      {
        userId,
        courseId,
        kind: "material",
        providerPostId: `m-${postId.toHexString()}`,
        contentHash: "h2",
        title: "Slides",
        text: null,
        sourceStatus: "available",
      },
    ]);
    const documentId = new ObjectId();
    await db.collection("documents").insertOne({
      _id: documentId,
      userId,
      assignmentId,
      courseId,
      fileName: "rubric.pdf",
      fileType: "pdf",
      extractedText: "Page one.\n\nPage two.",
      pages: [
        { page: 1, charStart: 0, charEnd: 11 },
        { page: 2, charStart: 11, charEnd: 20 },
      ],
      processingStatus: "processed",
    });
    return { userId, courseId, assignmentId, postId, documentId };
  }

  it("indexes every source with text and stores its passages", async () => {
    const { userId, postId } = await seed();
    const { deps, indexed } = engine();
    const out = await runIndexSources({ userId: userId.toHexString() }, deps);
    expect(out).toMatchObject({ status: "done", indexed: 3, unchanged: 0, removed: 0, chunks: 6 });
    expect(indexed.map((r) => r.source_type).sort()).toEqual([
      "assignment",
      "course_post",
      "document",
    ]);
    const post = indexed.find((r) => r.source_type === "course_post");
    expect(post).toMatchObject({
      label: "Announcement, 2026-12-01",
      text: "Quiz moved to Friday.",
    });
    const assignment = indexed.find((r) => r.source_type === "assignment");
    expect(assignment?.text).toBe("Design project\n\nSubmit a report.\n\nInclude a diagram.");
    const doc = indexed.find((r) => r.source_type === "document");
    expect(doc?.pages).toEqual([
      { page: 1, char_start: 0, char_end: 11 },
      { page: 2, char_start: 11, char_end: 20 },
    ]);
    const stored = await db
      .collection("documentChunks")
      .find({ userId, sourceId: postId })
      .toArray();
    expect(stored).toHaveLength(1);
    expect(stored[0]).toMatchObject({
      text: "Quiz moved to Friday.",
      embeddingModel: "embed-test",
    });
  });

  it("skips unchanged sources and re-indexes changed ones", async () => {
    const { userId, assignmentId } = await seed();
    await runIndexSources({ userId: userId.toHexString() }, engine().deps);
    await db
      .collection("assignments")
      .updateOne({ _id: assignmentId }, { $set: { originalDescription: "Submit a poster." } });
    const second = engine();
    const out = await runIndexSources({ userId: userId.toHexString() }, second.deps);
    expect(out).toMatchObject({ indexed: 1, unchanged: 2, removed: 0 });
    expect(second.indexed[0]?.source_id).toBe(assignmentId.toHexString());
    const chunks = await db.collection("documentChunks").find({ sourceId: assignmentId }).toArray();
    expect(chunks.map((c) => c["text"] as string)).toEqual(["Design project", "Submit a poster."]);
  });

  it("re-indexes everything when the embedding model changes", async () => {
    const { userId } = await seed();
    await runIndexSources({ userId: userId.toHexString() }, engine().deps);
    const out = await runIndexSources({ userId: userId.toHexString() }, engine("other").deps);
    expect(out).toMatchObject({ indexed: 3, unchanged: 0 });
  });

  it("removes passages of deleted or unavailable sources", async () => {
    const { userId, postId, documentId } = await seed();
    await runIndexSources({ userId: userId.toHexString() }, engine().deps);
    await db.collection("documents").deleteOne({ _id: documentId });
    await db
      .collection("coursePosts")
      .updateOne({ _id: postId }, { $set: { sourceStatus: "unavailable" } });
    const next = engine();
    const out = await runIndexSources({ userId: userId.toHexString() }, next.deps);
    expect(out).toMatchObject({ indexed: 0, unchanged: 1, removed: 2 });
    expect(next.removed.sort()).toEqual([postId.toHexString(), documentId.toHexString()].sort());
    expect(await db.collection("documentChunks").countDocuments({ userId })).toBe(3);
  });

  it("does nothing until an embedding model is configured", async () => {
    const { userId } = await seed();
    const { deps, indexed } = engine(null);
    expect(await runIndexSources({ userId: userId.toHexString() }, deps)).toEqual({
      status: "not_configured",
    });
    expect(indexed).toEqual([]);
  });
});

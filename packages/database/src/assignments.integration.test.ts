import { ObjectId, type Db } from "mongodb";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { closeMongo, getDb } from "./client";
import {
  getAssignment,
  listAssignments,
  listAssignmentVersions,
  syncCourseAssignments,
  type IncomingAssignment,
  type IncomingSubmission,
} from "./repositories/assignments";
import { ensureDatabase } from "./setup";

/** Real MongoDB only (MONGODB_INTEGRATION=1). Throwaway database. */
const enabled = process.env.MONGODB_INTEGRATION === "1";

/** Fails the test with a clear message instead of a non-null assertion. */
function must<T>(value: T | null | undefined, what = "value"): T {
  if (value === null || value === undefined) throw new Error(`expected ${what}`);
  return value;
}

const item = (id: string, over: Partial<IncomingAssignment> = {}): IncomingAssignment => ({
  providerAssignmentId: id,
  title: `Assignment ${id}`,
  description: `Instructions for ${id}.`,
  due: {
    date: "2026-12-10",
    time: "23:59:00",
    timezone: "UTC",
    instant: "2026-12-10T23:59:00Z",
    origin: "classroom_structured",
  },
  sourceUrl: `https://classroom.google.com/c/x/a/${id}`,
  providerCreatedAt: "2026-11-01T00:00:00Z",
  providerUpdatedAt: "2026-11-01T00:00:00Z",
  workType: "ASSIGNMENT",
  maxPoints: 10,
  state: "PUBLISHED",
  materials: [],
  raw: { id, title: `Assignment ${id}` },
  ...over,
});

const sub = (
  id: string,
  status: IncomingSubmission["status"],
  state: string,
): IncomingSubmission => ({
  providerAssignmentId: id,
  status,
  snapshot: { state, late: false, assignedGrade: null, updateTime: null, url: null },
});

describe.skipIf(!enabled)("assignment sync (real MongoDB)", () => {
  let db: Db;
  beforeAll(async () => {
    db = await getDb(
      process.env.MONGODB_URI ?? "mongodb://localhost:27017",
      `acadely_assign_test_${Date.now()}`,
    );
    await ensureDatabase(db);
  });
  afterAll(async () => {
    await db.dropDatabase();
    await closeMongo();
  });

  const ctx = () => ({
    userId: new ObjectId(),
    connectedAccountId: new ObjectId(),
    courseId: new ObjectId(),
    providerCourseId: `course-${new ObjectId().toHexString()}`,
  });
  const run = (
    c: ReturnType<typeof ctx>,
    listing: IncomingAssignment[],
    submissions: IncomingSubmission[] = [],
    now?: Date,
  ) => syncCourseAssignments(db, { ...c, listing, submissions }, now);

  it("detects new coursework and stores version 1 with the raw payload", async () => {
    const c = ctx();
    const r = await run(c, [item("a1"), item("a2")]);
    expect(r).toMatchObject({ created: 2, updated: 0, unchanged: 0, removed: 0 });
    expect(r.events.map((e) => e.type)).toEqual(["detected", "detected"]);
    const a = must((await listAssignments(db, c.userId))[0], "assignment");
    expect(a?.sourceVersion).toBe(1);
    expect(a?.verificationStatus).toBe("pending");
    const raw = await db.collection("sourceVersions").findOne({ entityId: a._id });
    expect(raw?.raw).toMatchObject({ id: a.providerAssignmentId });
  });

  it("creates no new version when nothing meaningful changed", async () => {
    const c = ctx();
    await run(c, [item("a1")]);
    // Only providerUpdatedAt and key order differ: not a content change.
    const r = await run(c, [
      item("a1", {
        providerUpdatedAt: "2026-11-05T00:00:00Z",
        raw: { title: "Assignment a1", id: "a1" },
      }),
    ]);
    expect(r).toMatchObject({ created: 0, updated: 0, unchanged: 1 });
    const a = must((await listAssignments(db, c.userId))[0], "assignment");
    expect(await listAssignmentVersions(db, c.userId, a._id)).toHaveLength(1);
  });

  it("versions an edited description with a field-level diff and resets analysis", async () => {
    const c = ctx();
    await run(c, [item("a1")]);
    const r = await run(c, [
      item("a1", { description: "Instructions for a1. Now with a rubric." }),
    ]);
    expect(r.updated).toBe(1);
    expect(r.events).toEqual([
      expect.objectContaining({ type: "updated", version: 2, fields: ["description"] }),
    ]);
    const a = must((await listAssignments(db, c.userId))[0], "assignment");
    expect(a?.originalDescription).toBe("Instructions for a1. Now with a rubric.");
    const [v2, v1] = await listAssignmentVersions(db, c.userId, a._id);
    expect(v2?.version).toBe(2);
    expect(v2?.diff).toEqual([
      {
        field: "description",
        before: "Instructions for a1.",
        after: "Instructions for a1. Now with a rubric.",
      },
    ]);
    expect(v1?.content.description).toBe("Instructions for a1."); // old version kept unchanged
    expect(a?.currentSourceVersionId.equals(must(v2, "version 2")._id)).toBe(true);
  });

  it("reports deadline changes with the old and new due date", async () => {
    const c = ctx();
    await run(c, [item("a1")]);
    const moved = {
      date: "2026-12-12",
      time: "17:00:00",
      timezone: "UTC",
      instant: "2026-12-12T17:00:00Z",
      origin: "classroom_structured" as const,
    };
    const r = await run(c, [item("a1", { due: moved })]);
    const change = r.events.find((e) => e.type === "deadline_changed");
    expect(change).toMatchObject({
      version: 2,
      before: { instant: "2026-12-10T23:59:00Z" },
      after: { instant: "2026-12-12T17:00:00Z" },
    });
  });

  it("reports a deadline being removed (and never invents one)", async () => {
    const c = ctx();
    await run(c, [item("a1")]);
    const r = await run(c, [item("a1", { due: null })]);
    expect(r.events.find((e) => e.type === "deadline_changed")).toMatchObject({ after: null });
    expect((await listAssignments(db, c.userId))[0]?.due).toBeNull();
  });

  it("marks coursework missing from the listing as removed, then restores it", async () => {
    const c = ctx();
    await run(c, [item("a1"), item("a2")]);
    const removed = await run(c, [item("a1")]);
    expect(removed).toMatchObject({ removed: 1 });
    const all = await listAssignments(db, c.userId);
    expect(all).toHaveLength(2); // never deleted
    expect(all.find((a) => a.providerAssignmentId === "a2")?.sourceStatus).toBe("unavailable");
    const restored = await run(c, [item("a1"), item("a2")]);
    expect(restored.restored).toBe(1);
    expect((await listAssignments(db, c.userId)).every((a) => a.sourceStatus === "available")).toBe(
      true,
    );
  });

  it("counts duplicate ids within one listing and stores them once", async () => {
    const c = ctx();
    const r = await run(c, [item("a1"), item("a1")]);
    expect(r).toMatchObject({ created: 1, duplicatesInListing: 1 });
    expect(await listAssignments(db, c.userId)).toHaveLength(1);
  });

  it("is safe when two syncs run at the same time", async () => {
    const c = ctx();
    await Promise.all([run(c, [item("a1"), item("a2")]), run(c, [item("a1"), item("a2")])]);
    expect(await listAssignments(db, c.userId)).toHaveLength(2);
    const a = must((await listAssignments(db, c.userId))[0], "assignment");
    expect(await listAssignmentVersions(db, c.userId, a._id)).toHaveLength(1);
    // Concurrent edits: exactly one version 2.
    await Promise.all([
      run(c, [item("a1", { title: "New" }), item("a2")]),
      run(c, [item("a1", { title: "New" }), item("a2")]),
    ]);
    const a1 = must(
      (await listAssignments(db, c.userId)).find((x) => x.providerAssignmentId === "a1"),
      "a1",
    );
    expect((await listAssignmentVersions(db, c.userId, a1._id)).map((v) => v.version)).toEqual([
      2, 1,
    ]);
  });

  it("takes turned-in/returned status from Classroom and resets after un-submitting", async () => {
    const c = ctx();
    await run(c, [item("a1")], [sub("a1", "turned_in", "TURNED_IN")]);
    expect((await listAssignments(db, c.userId))[0]?.status).toBe("turned_in");
    await run(c, [item("a1")], [sub("a1", null, "RECLAIMED_BY_STUDENT")]);
    const a = (await listAssignments(db, c.userId))[0];
    expect(a?.status).toBe("not_started");
    expect(a?.submission?.state).toBe("RECLAIMED_BY_STUDENT");
  });

  it("isolates students: the same Classroom ids for two users never mix", async () => {
    const shared = {
      courseId: new ObjectId(),
      providerCourseId: "same-course",
      connectedAccountId: new ObjectId(),
    };
    const a = { ...shared, userId: new ObjectId() };
    const b = { ...shared, userId: new ObjectId() };
    await run(a, [item("x1")]);
    await run(b, [item("x1", { title: "B's version" })]);
    const aDoc = must((await listAssignments(db, a.userId))[0], "assignment");
    expect(aDoc?.title).toBe("Assignment x1");
    expect(await getAssignment(db, b.userId, aDoc._id)).toBeNull();
    expect(await listAssignmentVersions(db, b.userId, aDoc._id)).toEqual([]);
  });
});

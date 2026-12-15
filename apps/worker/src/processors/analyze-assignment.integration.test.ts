import { AiEngineError, type AnalysisResult, type AnalyzeRequest } from "@acadely/ai-client";
import {
  closeMongo,
  createAnalysisRun,
  ensureDatabase,
  getAssignment,
  getAssignmentAnalysis,
  getDb,
  insertDocument,
  listAudit,
  type AssignmentDoc,
  type DocumentDoc,
} from "@acadely/database";
import { ObjectId, type Db } from "mongodb";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildSources, runAnalysis } from "./analyze-assignment";

/** Real MongoDB (MONGODB_INTEGRATION=1) with a scripted AI engine. */
const enabled = process.env.MONGODB_INTEGRATION === "1";
const NOW = new Date("2026-12-01T10:00:00Z");
const DESCRIPTION = "Implement a scheduler in C. Submit a PDF report.";

describe.skipIf(!enabled)("assignment analysis (real MongoDB, fake AI engine)", () => {
  let db: Db;
  beforeAll(async () => {
    db = await getDb(
      process.env.MONGODB_URI ?? "mongodb://localhost:27017",
      `acadely_analysis_test_${Date.now()}`,
    );
    await ensureDatabase(db);
  });
  afterAll(async () => {
    await db.dropDatabase();
    await closeMongo();
  });

  async function assignment(over: Partial<AssignmentDoc> = {}): Promise<AssignmentDoc> {
    const doc: AssignmentDoc = {
      _id: new ObjectId(),
      userId: new ObjectId(),
      courseId: new ObjectId(),
      connectedAccountId: new ObjectId(),
      provider: "google_classroom",
      providerCourseId: "c1",
      providerAssignmentId: `w-${new ObjectId().toHexString()}`,
      title: "Lab 4",
      originalDescription: DESCRIPTION,
      due: {
        date: "2026-12-10",
        time: "18:59:00",
        timezone: "UTC",
        instant: "2026-12-10T18:59:00Z",
        origin: "classroom_structured",
      },
      materials: [
        { kind: "drive", id: "f1", title: "rubric.pdf", url: null },
        { kind: "drive", id: "f2", title: "starter.zip", url: null },
      ],
      sourceMetadata: {
        sourceUrl: "https://classroom.google.com/c/x/a/y",
        providerCreatedAt: null,
        providerUpdatedAt: null,
        workType: "ASSIGNMENT",
        maxPoints: 100,
        state: "PUBLISHED",
      },
      contentHash: "h1",
      sourceVersion: 1,
      currentSourceVersionId: new ObjectId(),
      submission: null,
      status: "not_started",
      verificationStatus: "pending",
      sourceStatus: "available",
      firstSeenAt: NOW,
      lastSyncedAt: NOW,
      createdAt: NOW,
      updatedAt: NOW,
      ...over,
    };
    await db.collection<AssignmentDoc>("assignments").insertOne(doc);
    return doc;
  }

  const ev = (sourceId: string, quote: string, text: string) => {
    const start = text.indexOf(quote);
    return {
      source_id: sourceId,
      source_label: "x",
      quote,
      char_start: start,
      char_end: start + quote.length,
      page: null,
    };
  };

  function engineResult(req: AnalyzeRequest, over: Partial<AnalysisResult> = {}): AnalysisResult {
    return {
      assignment_id: req.assignment_id,
      source_version_id: req.source_version_id,
      verification_status: "analyzed",
      requirements: [
        {
          text: "Implement a scheduler in C",
          type: "deliverable",
          verification: "verified",
          evidence: ev("description", "Implement a scheduler in C", DESCRIPTION),
          rejection_reason: null,
        },
        {
          text: "Use Java",
          type: "language",
          verification: "rejected",
          evidence: null,
          rejection_reason: "Quote not found in any source.",
        },
      ],
      deadline_mentions: [],
      ambiguities: [],
      missing_fields: [],
      validation: [{ name: "Evidence", status: "warning", detail: "1 rejected" }],
      injection_findings: [],
      model: "qwen3:1.7b",
      prompt_version: "extract-v1",
      duration_ms: 900,
      proposed_count: 2,
      rejected_count: 1,
      ...over,
    };
  }

  it("a file picked from Drive counts as read even if its name changed since", async () => {
    const a = await assignment();
    const doc: DocumentDoc = {
      _id: new ObjectId(),
      userId: a.userId,
      assignmentId: a._id,
      courseId: a.courseId,
      origin: "drive",
      driveFileId: "f1",
      fileName: "rubric (final).pdf",
      fileType: "pdf",
      sizeBytes: 10,
      sha256: "abc",
      extractedText: "Clear discussion.",
      pages: [],
      truncated: false,
      processingStatus: "processed",
      processingError: null,
      createdAt: NOW,
    };
    expect(buildSources(a, []).unread).toEqual(["rubric.pdf", "starter.zip"]);
    expect(buildSources(a, [doc]).unread).toEqual(["starter.zip"]);
  });

  it("sends only real sources, stores verified evidence and updates the assignment", async () => {
    const a = await assignment();
    const rubricText = "Report (60%): clear discussion.";
    const doc = await insertDocument(db, {
      userId: a.userId,
      assignmentId: a._id,
      courseId: a.courseId,
      origin: "upload",
      fileName: "rubric.pdf",
      fileType: "pdf",
      sizeBytes: 1000,
      sha256: "abc",
      extractedText: rubricText,
      pages: [{ page: 1, charStart: 0, charEnd: rubricText.length }],
      truncated: false,
      processingStatus: "processed",
      processingError: null,
    });
    const { run } = await createAnalysisRun(db, { assignment: a, trigger: "student", now: NOW });
    let sent: AnalyzeRequest | undefined;
    const outcome = await runAnalysis(
      { userId: a.userId.toHexString(), analysisId: run._id.toHexString() },
      {
        db,
        now: () => NOW,
        analyze: async (req) => {
          sent = req;
          return engineResult(req, {
            verification_status: "needs_clarification",
            ambiguities: [
              {
                question: "Which pages count?",
                evidence: ev(doc._id.toHexString(), "clear discussion", rubricText),
              },
            ],
          });
        },
      },
      false,
    );
    expect(outcome).toEqual({ status: "completed", outcome: "needs_clarification", applied: true });

    // What the engine received: the description and the uploaded rubric, and the attachment
    // the student didn't share listed as unread (rubric.pdf was shared, matched by name).
    expect(sent?.sources.map((s) => s.label)).toEqual(["Classroom description", "rubric.pdf"]);
    expect(sent?.sources[1]?.pages).toEqual([
      { page: 1, char_start: 0, char_end: rubricText.length },
    ]);
    expect(sent?.unread_attachments).toEqual(["starter.zip"]);
    expect(sent?.structured_due?.instant).toBe("2026-12-10T18:59:00Z");

    const stored = await getAssignmentAnalysis(db, a.userId, a._id);
    expect(stored.latestRun?.runStatus).toBe("completed");
    expect(stored.latestRun?.active).toBeUndefined();
    const c = stored.completed;
    expect(c?.requirements.map((r) => [r.requirementText, r.verificationStatus])).toEqual([
      ["Implement a scheduler in C", "verified"],
      ["Use Java", "rejected"],
    ]);
    const e = c?.evidence.get(c.requirements[0]?.sourceEvidenceId?.toHexString() ?? "");
    expect(e?.originalText).toBe("Implement a scheduler in C");
    expect(DESCRIPTION.slice(e?.charStart, e?.charEnd)).toBe(e?.originalText);
    expect(e?.sourceUrl).toBe("https://classroom.google.com/c/x/a/y");
    expect(c?.run.ambiguities).toHaveLength(1);
    expect(c?.evidence.get(c.run.ambiguities[0]?.evidenceId.toHexString() ?? "")?.sourceLabel).toBe(
      "rubric.pdf",
    );
    expect(c?.run.sources.map((s) => s.sourceType)).toEqual([
      "coursework_description",
      "attachment",
    ]);

    expect((await getAssignment(db, a.userId, a._id))?.verificationStatus).toBe(
      "needs_clarification",
    );
    const audit = await listAudit(db, a.userId);
    expect(audit[0]).toMatchObject({ action: "assignment.analyzed", actor: "agent" });
  });

  it("allows one active run per assignment", async () => {
    const a = await assignment();
    const first = await createAnalysisRun(db, { assignment: a, trigger: "student" });
    const second = await createAnalysisRun(db, { assignment: a, trigger: "student" });
    expect(first.created).toBe(true);
    expect(second.created).toBe(false);
    expect(second.run._id.equals(first.run._id)).toBe(true);
  });

  it("doesn't overwrite the status of a newer assignment version", async () => {
    const a = await assignment();
    const { run } = await createAnalysisRun(db, { assignment: a, trigger: "student" });
    const outcome = await runAnalysis(
      { userId: a.userId.toHexString(), analysisId: run._id.toHexString() },
      {
        db,
        analyze: async (req) => {
          // A sync stores version 2 while the model is running.
          await db
            .collection<AssignmentDoc>("assignments")
            .updateOne(
              { _id: a._id },
              { $set: { sourceVersion: 2, currentSourceVersionId: new ObjectId() } },
            );
          return engineResult(req);
        },
      },
      false,
    );
    expect(outcome).toMatchObject({ status: "completed", applied: false });
    expect((await getAssignment(db, a.userId, a._id))?.verificationStatus).toBe("pending");
  });

  it("requeues on a temporary engine failure and records the final failure", async () => {
    const a = await assignment();
    const { run } = await createAnalysisRun(db, { assignment: a, trigger: "student" });
    const job = { userId: a.userId.toHexString(), analysisId: run._id.toHexString() };
    const down = async (): Promise<AnalysisResult> => {
      throw new AiEngineError("llm_unavailable", true, "down");
    };
    expect(await runAnalysis(job, { db, analyze: down }, false)).toEqual({
      status: "retry",
      category: "llm_unavailable",
    });
    expect((await getAssignmentAnalysis(db, a.userId, a._id)).latestRun).toMatchObject({
      runStatus: "queued",
      errorCategory: "llm_unavailable",
    });
    expect(await runAnalysis(job, { db, analyze: down }, true)).toEqual({
      status: "failed",
      category: "llm_unavailable",
    });
    const after = await getAssignmentAnalysis(db, a.userId, a._id);
    expect(after.latestRun?.runStatus).toBe("failed");
    expect(after.completed).toBeNull();
    // Nothing is claimed about the assignment when analysis failed.
    expect((await getAssignment(db, a.userId, a._id))?.verificationStatus).toBe("pending");
    // A finished run frees the slot for a new one.
    expect((await createAnalysisRun(db, { assignment: a, trigger: "student" })).created).toBe(true);
  });

  it("skips a run that is no longer active, and never reads another student's run", async () => {
    const a = await assignment();
    const { run } = await createAnalysisRun(db, { assignment: a, trigger: "student" });
    const stranger = new ObjectId().toHexString();
    let called = false;
    const outcome = await runAnalysis(
      { userId: stranger, analysisId: run._id.toHexString() },
      {
        db,
        analyze: async (req) => {
          called = true;
          return engineResult(req);
        },
      },
      false,
    );
    expect(outcome).toEqual({ status: "skipped", reason: "run_not_active" });
    expect(called).toBe(false);
  });
});

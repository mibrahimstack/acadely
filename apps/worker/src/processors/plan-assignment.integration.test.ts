import {
  AiEngineError,
  type PlanResumeRequest,
  type PlanRunRequest,
  type PlanRunResult,
} from "@acadely/ai-client";
import {
  closeMongo,
  createPlanExecution,
  decideApproval,
  ensureDatabase,
  getAssignmentPlan,
  getDb,
  listAudit,
  setTaskStatus,
  type AssignmentDoc,
  type AssignmentRequirementDoc,
} from "@acadely/database";
import { ObjectId, type Db } from "mongodb";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { resumePlanJob, runPlanJob, type PlanDeps } from "./plan-assignment";

function must<T>(value: T | null | undefined): T {
  if (value === null || value === undefined) throw new Error("expected a value");
  return value;
}

/** Real MongoDB (MONGODB_INTEGRATION=1) with a scripted AI engine. */
const enabled = process.env.MONGODB_INTEGRATION === "1";
const NOW = new Date("2026-12-09T10:00:00Z");

describe.skipIf(!enabled)("planning runs (real MongoDB, fake AI engine)", () => {
  let db: Db;
  beforeAll(async () => {
    db = await getDb(
      process.env.MONGODB_URI ?? "mongodb://localhost:27017",
      `acadely_plan_test_${Date.now()}`,
    );
    await ensureDatabase(db);
  });
  afterAll(async () => {
    await db.dropDatabase();
    await closeMongo();
  });

  async function setup(requirementTexts = ["A complete SRS report", "Usability testing"]) {
    const userId = new ObjectId();
    const assignment = {
      _id: new ObjectId(),
      userId,
      courseId: new ObjectId(),
      provider: "google_classroom",
      providerAssignmentId: `w-${new ObjectId().toHexString()}`,
      title: "SRS Document Submission",
    } as unknown as AssignmentDoc;
    await db.collection("assignments").insertOne(assignment);
    const analysisId = new ObjectId();
    const requirement = (
      order: number,
      text: string,
      verificationStatus: AssignmentRequirementDoc["verificationStatus"],
    ): AssignmentRequirementDoc => ({
      _id: new ObjectId(),
      userId,
      assignmentId: assignment._id,
      analysisId,
      order,
      requirementText: text,
      requirementType: "deliverable",
      sourceEvidenceId: verificationStatus === "verified" ? new ObjectId() : null,
      extractionMethod: "llm_quoted",
      verificationStatus,
      rejectionReason: verificationStatus === "verified" ? null : "Quote not found.",
      isOptionalSuggestion: false,
      createdAt: NOW,
    });
    const reqs = requirementTexts.map((text, i) => requirement(i, text, "verified"));
    // A rejected proposal must never reach the planner.
    reqs.push(requirement(99, "Invented requirement", "rejected"));
    await db.collection<AssignmentRequirementDoc>("assignmentRequirements").insertMany(reqs);
    const { execution } = await createPlanExecution(db, { assignment, analysisId, now: NOW });
    return { userId, assignment, analysisId, reqs, execution };
  }

  const succeeded = (req: PlanRunRequest): PlanRunResult => ({
    thread_id: req.thread_id,
    status: "succeeded",
    tasks: req.requirements.map((r, i) => ({
      title: `Do: ${r.text}`,
      requirement_ids: [r.id],
      depends_on: i ? [i - 1] : [],
      task_type: "required",
      origin: "model",
    })),
    approval: null,
    steps: [
      { node: "propose", summary: "proposed", ms: 100 },
      { node: "validate", summary: "validated", ms: 1 },
      { node: "approval", summary: "No progress to replace.", ms: 0 },
    ],
    notes: [],
    model: "granite4.2:3b",
    prompt_version: "plan-v1",
  });

  function deps(over: Partial<PlanDeps> = {}) {
    const runs: PlanRunRequest[] = [];
    const resumes: PlanResumeRequest[] = [];
    const d: PlanDeps = {
      db,
      now: () => NOW,
      planRun: async (r) => {
        runs.push(r);
        return succeeded(r);
      },
      planResume: async (r) => {
        resumes.push(r);
        throw new Error("not expected");
      },
      ...over,
    };
    return { d, runs, resumes };
  }

  it("builds a plan from verified requirements only and stores it", async () => {
    const s = await setup();
    const { d, runs } = deps();
    const job = { userId: s.userId.toHexString(), executionId: s.execution._id.toHexString() };
    const outcome = await runPlanJob(job, d, false);
    expect(outcome).toEqual({ status: "completed", outcome: "created", tasks: 2 });

    const sent = must(runs[0]);
    expect(sent.thread_id).toBe(s.execution.threadId);
    expect(sent.requirements.map((r) => r.text)).toEqual([
      "A complete SRS report",
      "Usability testing",
    ]);
    expect(sent.existing_plan).toBeNull();

    const plan = await getAssignmentPlan(db, s.userId, s.assignment._id);
    expect(plan.tasks.map((t) => t.title)).toEqual([
      "Do: A complete SRS report",
      "Do: Usability testing",
    ]);
    expect(plan.tasks[0]?.requirementIds[0]?.equals(must(s.reqs[0])._id)).toBe(true);
    expect(plan.execution?.steps.map((x) => x.node)).toEqual(["propose", "validate", "approval"]);
    const audit = await listAudit(db, s.userId);
    expect(audit.map((a) => a.action)).toContain("plan.created");
  });

  it("requeues on a temporary engine failure and records the last one", async () => {
    const s = await setup();
    const down = new AiEngineError("ai_engine_unreachable", true, "down");
    const { d } = deps({ planRun: () => Promise.reject(down) });
    const job = { userId: s.userId.toHexString(), executionId: s.execution._id.toHexString() };
    expect(await runPlanJob(job, d, false)).toEqual({
      status: "retry",
      category: "ai_engine_unreachable",
    });
    let plan = await getAssignmentPlan(db, s.userId, s.assignment._id);
    expect(plan.execution?.executionStatus).toBe("queued");
    expect(await runPlanJob(job, d, true)).toEqual({
      status: "failed",
      category: "ai_engine_unreachable",
    });
    plan = await getAssignmentPlan(db, s.userId, s.assignment._id);
    expect(plan.execution?.executionStatus).toBe("failed");
    expect(plan.execution?.attempt).toBe(2);
  });

  it("pauses for approval when progress would be replaced, then continues", async () => {
    const s = await setup();
    // A first plan with one task done.
    const first = deps();
    await runPlanJob(
      { userId: s.userId.toHexString(), executionId: s.execution._id.toHexString() },
      first.d,
      false,
    );
    const current = await getAssignmentPlan(db, s.userId, s.assignment._id);
    await setTaskStatus(db, s.userId, must(current.tasks[0])._id, "done");

    const { execution } = await createPlanExecution(db, {
      assignment: s.assignment,
      analysisId: s.analysisId,
      now: NOW,
    });
    const job = { userId: s.userId.toHexString(), executionId: execution._id.toHexString() };
    const { d, runs, resumes } = deps({
      planRun: async (r) => {
        runs.push(r);
        return {
          ...succeeded(r),
          status: "interrupted",
          approval: { kind: "replace_plan", message: "Replace?", done: 1, total: 2, new_tasks: 2 },
        };
      },
      planResume: async (r) => {
        resumes.push(r);
        return succeeded({ ...must(runs[0]), thread_id: r.thread_id });
      },
    });
    expect(await runPlanJob(job, d, false)).toEqual({ status: "interrupted" });
    expect(runs[0]?.existing_plan).toEqual({ tasks: 2, done: 1 });

    const paused = await getAssignmentPlan(db, s.userId, s.assignment._id);
    expect(paused.execution?.executionStatus).toBe("interrupted");
    expect(paused.execution?.active).toBe(true); // no second run until the student decides
    expect(paused.approval?.status).toBe("pending");
    expect(paused.tasks[0]?.status).toBe("done"); // nothing replaced yet

    const decided = await decideApproval(db, s.userId, must(paused.approval)._id, "approved");
    expect(decided?.status).toBe("approved");
    const outcome = await resumePlanJob(
      { ...job, approvalId: must(decided)._id.toHexString(), decision: "approved" },
      d,
      false,
    );
    expect(outcome).toEqual({ status: "completed", outcome: "replaced", tasks: 2 });
    expect(resumes[0]).toEqual({
      thread_id: execution.threadId,
      user_id: s.userId.toHexString(),
      decision: "approved",
    });
    const after = await getAssignmentPlan(db, s.userId, s.assignment._id);
    expect(after.tasks.every((t) => t.status === "todo" && t.planVersion === 2)).toBe(true);
    expect((await listAudit(db, s.userId)).map((a) => a.action)).toEqual(
      expect.arrayContaining(["plan.approval_requested", "plan.replaced"]),
    );
  });

  it("fails clearly when the analysis has no verified requirement", async () => {
    const s = await setup([]);
    const { d, runs } = deps();
    const outcome = await runPlanJob(
      { userId: s.userId.toHexString(), executionId: s.execution._id.toHexString() },
      d,
      false,
    );
    expect(outcome).toEqual({ status: "failed", category: "no_verified_requirements" });
    expect(runs).toHaveLength(0);
  });

  it("ignores a job for another student's run", async () => {
    const s = await setup();
    const { d, runs } = deps();
    const outcome = await runPlanJob(
      { userId: new ObjectId().toHexString(), executionId: s.execution._id.toHexString() },
      d,
      false,
    );
    expect(outcome).toEqual({ status: "skipped", reason: "run_not_active" });
    expect(runs).toHaveLength(0);
  });
});

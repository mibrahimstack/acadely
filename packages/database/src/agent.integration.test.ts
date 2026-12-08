import { ObjectId, type Db } from "mongodb";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { closeMongo, getDb } from "./client";
import { deleteUserData } from "./repositories/account-data";
import {
  completeExecution,
  createPlanExecution,
  decideApproval,
  failExecution,
  getAssignmentPlan,
  interruptExecution,
  planProgress,
  planProgressByAssignment,
  setTaskStatus,
  startExecution,
  type PlannedTaskInput,
} from "./repositories/agent";
import { ensureDatabase } from "./setup";
import type { AssignmentDoc } from "./types";

/** Real MongoDB only (MONGODB_INTEGRATION=1). Throwaway database. */
const enabled = process.env.MONGODB_INTEGRATION === "1";

function must<T>(value: T | null | undefined, what = "value"): T {
  if (value === null || value === undefined) throw new Error(`expected ${what}`);
  return value;
}

const report = {
  steps: [{ node: "propose", summary: "ok", ms: 5 }],
  notes: [],
  model: "m",
  promptVersion: "plan-v1",
};

describe.skipIf(!enabled)("agent repositories (real MongoDB)", () => {
  let db: Db;
  beforeAll(async () => {
    db = await getDb(
      process.env.MONGODB_URI ?? "mongodb://localhost:27017",
      `acadely_agent_test_${Date.now()}`,
    );
    await ensureDatabase(db);
  });
  afterAll(async () => {
    await db.dropDatabase();
    await closeMongo();
  });

  const assignment = (userId = new ObjectId()) =>
    ({ _id: new ObjectId(), userId }) as unknown as AssignmentDoc;
  const req1 = new ObjectId();
  const req2 = new ObjectId();
  const planned: PlannedTaskInput[] = [
    {
      title: "Research users",
      requirementIds: [req1.toHexString()],
      dependsOn: [],
      taskType: "required",
      origin: "model",
    },
    {
      title: "Write the report",
      requirementIds: [req2.toHexString()],
      dependsOn: [0, 5],
      taskType: "required",
      origin: "model",
    },
    {
      title: "Proofread",
      requirementIds: [],
      dependsOn: [1],
      taskType: "suggestion",
      origin: "model",
    },
  ];

  async function finishedPlan(a: AssignmentDoc) {
    const { execution } = await createPlanExecution(db, {
      assignment: a,
      analysisId: new ObjectId(),
    });
    must(await startExecution(db, a.userId, execution._id));
    return completeExecution(db, execution, { status: "succeeded", tasks: planned, ...report });
  }

  it("allows one active planning run per assignment and reuses it", async () => {
    const a = assignment();
    const first = await createPlanExecution(db, { assignment: a, analysisId: new ObjectId() });
    const second = await createPlanExecution(db, { assignment: a, analysisId: new ObjectId() });
    expect(first.created).toBe(true);
    expect(second.created).toBe(false);
    expect(second.execution._id.equals(first.execution._id)).toBe(true);
    expect(first.execution.threadId).toBe(first.execution._id.toHexString());
    await failExecution(db, a.userId, first.execution._id, "llm_unavailable");
    expect(
      (await createPlanExecution(db, { assignment: a, analysisId: new ObjectId() })).created,
    ).toBe(true);
  });

  it("stores a plan with links to requirements and earlier tasks only", async () => {
    const a = assignment();
    const done = await finishedPlan(a);
    expect(done).toEqual({ outcome: "created", tasks: 3 });
    const plan = await getAssignmentPlan(db, a.userId, a._id);
    expect(plan.tasks.map((t) => t.title)).toEqual([
      "Research users",
      "Write the report",
      "Proofread",
    ]);
    const [t0, t1, t2] = plan.tasks;
    expect(t0?.requirementIds.map(String)).toEqual([req1.toHexString()]);
    // The out-of-range dependency (5) is dropped; only earlier tasks are kept.
    expect(t1?.dependsOn.map(String)).toEqual([t0?._id.toHexString()]);
    expect(t2?.taskType).toBe("suggestion");
    expect(plan.execution?.executionStatus).toBe("succeeded");
    expect(plan.execution?.active).toBeUndefined();
  });

  it("is safe to complete twice (a retried worker step)", async () => {
    const a = assignment();
    const { execution } = await createPlanExecution(db, {
      assignment: a,
      analysisId: new ObjectId(),
    });
    await completeExecution(db, execution, { status: "succeeded", tasks: planned, ...report });
    await completeExecution(db, execution, { status: "succeeded", tasks: planned, ...report });
    expect((await getAssignmentPlan(db, a.userId, a._id)).tasks).toHaveLength(3);
  });

  it("replaces the previous plan, and keeps it when the student says no", async () => {
    const a = assignment();
    await finishedPlan(a);
    const before = await getAssignmentPlan(db, a.userId, a._id);
    await setTaskStatus(db, a.userId, must(before.tasks[0])._id, "done");
    expect(await planProgress(db, a.userId, a._id)).toEqual({ tasks: 3, done: 1 });

    // A second run pauses for approval; the approval is recorded once.
    const { execution } = await createPlanExecution(db, {
      assignment: a,
      analysisId: new ObjectId(),
    });
    const preview = { message: "Replace?", done: 1, total: 3, newTasks: 3 };
    const approval = await interruptExecution(db, execution, report, preview);
    const again = await interruptExecution(db, execution, report, preview);
    expect(again._id.equals(approval._id)).toBe(true);
    expect((await getAssignmentPlan(db, a.userId, a._id)).approval?.status).toBe("pending");

    // Another student can't decide it; a decision can't be made twice.
    expect(await decideApproval(db, new ObjectId(), approval._id, "approved")).toBeNull();
    expect((await decideApproval(db, a.userId, approval._id, "rejected"))?.status).toBe("rejected");
    expect(await decideApproval(db, a.userId, approval._id, "approved")).toBeNull();

    const kept = await completeExecution(db, execution, {
      status: "kept_existing",
      tasks: [],
      ...report,
    });
    expect(kept.outcome).toBe("kept_existing");
    expect(await planProgress(db, a.userId, a._id)).toEqual({ tasks: 3, done: 1 });

    const replaced = await finishedPlan(a);
    expect(replaced.outcome).toBe("replaced");
    const after = await getAssignmentPlan(db, a.userId, a._id);
    expect(after.tasks.every((t) => t.planVersion === 2)).toBe(true);
    expect(await db.collection("agentTasks").countDocuments({ assignmentId: a._id })).toBe(3);
  });

  it("counts progress per assignment and only lets the owner change a task", async () => {
    const a = assignment();
    await finishedPlan(a);
    const plan = await getAssignmentPlan(db, a.userId, a._id);
    const task = must(plan.tasks[1]);
    expect(await setTaskStatus(db, new ObjectId(), task._id, "done")).toBeNull();
    const updated = await setTaskStatus(db, a.userId, task._id, "done");
    expect(updated?.completedAt).toBeInstanceOf(Date);
    const progress = await planProgressByAssignment(db, a.userId, [a._id, new ObjectId()]);
    expect(progress.get(a._id.toHexString())).toEqual({ done: 1, total: 3 });
    expect((await setTaskStatus(db, a.userId, task._id, "todo"))?.completedAt).toBeNull();
  });

  it("deleting the account removes its agent checkpoints, and only its own", async () => {
    const mine = assignment();
    const theirs = assignment();
    const { execution } = await createPlanExecution(db, {
      assignment: mine,
      analysisId: new ObjectId(),
    });
    const other = await createPlanExecution(db, { assignment: theirs, analysisId: new ObjectId() });
    await db.collection("checkpoints").insertMany([
      { thread_id: execution.threadId, checkpoint_id: "1" },
      { thread_id: other.execution.threadId, checkpoint_id: "1" },
    ]);
    await db.collection("checkpoint_writes").insertOne({ thread_id: execution.threadId });
    const deleted = await deleteUserData(db, mine.userId);
    expect(deleted.agentCheckpoints).toBe(2);
    expect(deleted.agentExecutions).toBe(1);
    expect(
      await db.collection("checkpoints").countDocuments({ thread_id: other.execution.threadId }),
    ).toBe(1);
  });
});

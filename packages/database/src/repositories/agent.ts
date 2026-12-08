import { ObjectId, type Db } from "mongodb";
import type {
  AgentExecutionDoc,
  AgentStepRecord,
  AgentTaskDoc,
  AgentTaskStatus,
  ApprovalRequestDoc,
  AssignmentDoc,
} from "../types";

const executions = (db: Db) => db.collection<AgentExecutionDoc>("agentExecutions");
const tasks = (db: Db) => db.collection<AgentTaskDoc>("agentTasks");
const approvals = (db: Db) => db.collection<ApprovalRequestDoc>("approvalRequests");

/** LangGraph's collections (langgraph-checkpoint-mongodb defaults, in the same database). */
export const CHECKPOINT_COLLECTIONS = ["checkpoints", "checkpoint_writes"] as const;

function isDuplicateKey(err: unknown): boolean {
  return typeof err === "object" && err !== null && (err as { code?: unknown }).code === 11000;
}

/**
 * Creates a queued planning run, or returns the assignment's active one (queued, running or
 * waiting for the student's approval). One active run per assignment, by a unique index.
 */
export async function createPlanExecution(
  db: Db,
  args: { assignment: AssignmentDoc; analysisId: ObjectId; now?: Date },
): Promise<{ execution: AgentExecutionDoc; created: boolean }> {
  const { assignment: a } = args;
  const now = args.now ?? new Date();
  const _id = new ObjectId();
  const doc: AgentExecutionDoc = {
    _id,
    userId: a.userId,
    workflowId: "plan_assignment",
    threadId: _id.toHexString(),
    assignmentId: a._id,
    analysisId: args.analysisId,
    trigger: "student",
    executionStatus: "queued",
    active: true,
    outcome: null,
    attempt: 0,
    steps: [],
    notes: [],
    model: null,
    promptVersion: null,
    errorCategory: null,
    startedAt: now,
    updatedAt: now,
    completedAt: null,
  };
  try {
    await executions(db).insertOne(doc);
    return { execution: doc, created: true };
  } catch (err) {
    if (!isDuplicateKey(err)) throw err;
    const existing = await executions(db).findOne({
      assignmentId: a._id,
      userId: a.userId,
      active: true,
    });
    if (!existing) throw err; // finished between our insert and lookup; caller may retry
    return { execution: existing, created: false };
  }
}

export function getExecution(db: Db, userId: ObjectId, executionId: ObjectId) {
  return executions(db).findOne({ _id: executionId, userId });
}

/**
 * Marks a run as running. `from` lists the states it may start from: a new run is queued (or
 * running, when a previous attempt failed); a resumed run is waiting for the student's
 * decision. Null if the run isn't active or in one of those states.
 */
export function startExecution(
  db: Db,
  userId: ObjectId,
  executionId: ObjectId,
  now = new Date(),
  from: AgentExecutionDoc["executionStatus"][] = ["queued", "running"],
): Promise<AgentExecutionDoc | null> {
  return executions(db).findOneAndUpdate(
    { _id: executionId, userId, active: true, executionStatus: { $in: from } },
    {
      $set: { executionStatus: "running", updatedAt: now, errorCategory: null },
      $inc: { attempt: 1 },
    },
    { returnDocument: "after" },
  );
}

/** A temporary failure: the job will be retried and the run continues from its checkpoint. */
export async function requeueExecution(
  db: Db,
  userId: ObjectId,
  executionId: ObjectId,
  errorCategory: string,
  status: "queued" | "interrupted" = "queued",
): Promise<void> {
  await executions(db).updateOne(
    { _id: executionId, userId, active: true },
    { $set: { executionStatus: status, errorCategory, updatedAt: new Date() } },
  );
}

export async function failExecution(
  db: Db,
  userId: ObjectId,
  executionId: ObjectId,
  errorCategory: string,
  now = new Date(),
): Promise<void> {
  await executions(db).updateOne(
    { _id: executionId, userId, active: true },
    {
      $set: { executionStatus: "failed", errorCategory, updatedAt: now, completedAt: now },
      $unset: { active: "" },
    },
  );
}

interface RunReport {
  steps: AgentStepRecord[];
  notes: string[];
  model: string;
  promptVersion: string;
}

/**
 * The run paused for the student's decision: records the approval request (once per run) and
 * leaves the run active, so no second planning run can start until they decide.
 */
export async function interruptExecution(
  db: Db,
  execution: AgentExecutionDoc,
  report: RunReport,
  preview: ApprovalRequestDoc["payloadPreview"],
  now = new Date(),
): Promise<ApprovalRequestDoc> {
  await executions(db).updateOne(
    { _id: execution._id, userId: execution.userId, active: true },
    { $set: { executionStatus: "interrupted", updatedAt: now, ...report } },
  );
  const approval = await approvals(db).findOneAndUpdate(
    { executionId: execution._id, userId: execution.userId },
    {
      $setOnInsert: {
        _id: new ObjectId(),
        userId: execution.userId,
        executionId: execution._id,
        assignmentId: execution.assignmentId,
        action: "replace_plan",
        payloadPreview: preview,
        status: "pending",
        createdAt: now,
        decidedAt: null,
      },
    },
    { upsert: true, returnDocument: "after" },
  );
  if (!approval) throw new Error("approval request upsert returned nothing");
  return approval;
}

export interface PlannedTaskInput {
  title: string;
  requirementIds: string[];
  dependsOn: number[]; // indexes of earlier tasks
  taskType: AgentTaskDoc["taskType"];
  origin: AgentTaskDoc["origin"];
}

/**
 * Finishes a run. "succeeded" stores the plan as the assignment's new current version;
 * "kept_existing" leaves the current plan alone. Safe to repeat: tasks already written for
 * this run aren't written again.
 */
export async function completeExecution(
  db: Db,
  execution: AgentExecutionDoc,
  result: { status: "succeeded" | "kept_existing"; tasks: PlannedTaskInput[] } & RunReport,
  now = new Date(),
): Promise<{ outcome: NonNullable<AgentExecutionDoc["outcome"]>; tasks: number }> {
  const { userId, assignmentId } = execution;
  let outcome: NonNullable<AgentExecutionDoc["outcome"]> = "kept_existing";
  let written = 0;
  if (result.status === "succeeded") {
    const current = await tasks(db)
      .find({ userId, assignmentId })
      .sort({ planVersion: -1 })
      .limit(1)
      .next();
    const already = await tasks(db).countDocuments({ userId, executionId: execution._id });
    if (already === 0) {
      const planVersion = (current?.planVersion ?? 0) + 1;
      const ids: ObjectId[] = [];
      const docs = result.tasks.map((t, i): AgentTaskDoc => {
        const _id = new ObjectId();
        ids.push(_id);
        return {
          _id,
          userId,
          assignmentId,
          executionId: execution._id,
          analysisId: execution.analysisId,
          planVersion,
          order: i,
          title: t.title,
          requirementIds: t.requirementIds
            .filter((id) => ObjectId.isValid(id))
            .map((id) => new ObjectId(id)),
          dependsOn: t.dependsOn.filter((d) => d >= 0 && d < i).flatMap((d) => ids[d] ?? []),
          taskType: t.taskType,
          origin: t.origin,
          generatedBy: "agent",
          status: "todo",
          createdAt: now,
          updatedAt: now,
          completedAt: null,
        };
      });
      if (docs.length) await tasks(db).insertMany(docs);
      written = docs.length;
      // The new version is current from here; older versions are removed.
      await tasks(db).deleteMany({ userId, assignmentId, planVersion: { $lt: planVersion } });
    } else {
      written = already;
    }
    // A retry after the tasks were written sees its own plan as current: still "created".
    outcome = current && !current.executionId.equals(execution._id) ? "replaced" : "created";
  }
  await executions(db).updateOne(
    { _id: execution._id, userId },
    {
      $set: {
        executionStatus: "succeeded",
        outcome,
        updatedAt: now,
        completedAt: now,
        errorCategory: null,
        steps: result.steps,
        notes: result.notes,
        model: result.model,
        promptVersion: result.promptVersion,
      },
      $unset: { active: "" },
    },
  );
  return { outcome, tasks: written };
}

/** The student's decision. Returns null unless it was theirs and still pending. */
export function decideApproval(
  db: Db,
  userId: ObjectId,
  approvalId: ObjectId,
  decision: "approved" | "rejected",
  now = new Date(),
): Promise<ApprovalRequestDoc | null> {
  return approvals(db).findOneAndUpdate(
    { _id: approvalId, userId, status: "pending" },
    { $set: { status: decision, decidedAt: now } },
    { returnDocument: "after" },
  );
}

export function getApproval(db: Db, userId: ObjectId, approvalId: ObjectId) {
  return approvals(db).findOne({ _id: approvalId, userId });
}

export function getApprovalForExecution(db: Db, userId: ObjectId, executionId: ObjectId) {
  return approvals(db).findOne({ userId, executionId });
}

/** The current plan: tasks of the latest version, the latest run and its approval request. */
export async function getAssignmentPlan(db: Db, userId: ObjectId, assignmentId: ObjectId) {
  const [latest, execution] = await Promise.all([
    tasks(db).find({ userId, assignmentId }).sort({ planVersion: -1 }).limit(1).next(),
    executions(db).find({ userId, assignmentId }).sort({ startedAt: -1, _id: -1 }).limit(1).next(),
  ]);
  const [current, approval] = await Promise.all([
    latest
      ? tasks(db)
          .find({ userId, assignmentId, planVersion: latest.planVersion })
          .sort({ order: 1 })
          .toArray()
      : Promise.resolve([]),
    execution
      ? approvals(db).findOne({ userId, executionId: execution._id })
      : Promise.resolve(null),
  ]);
  return { tasks: current, execution, approval };
}

/** Done / total of the current plan, for a progress check before replacing it. */
export async function planProgress(db: Db, userId: ObjectId, assignmentId: ObjectId) {
  const { tasks: current } = await getAssignmentPlan(db, userId, assignmentId);
  return { tasks: current.length, done: current.filter((t) => t.status === "done").length };
}

/** Done / total of the current plan for many assignments at once (lists, dashboard). */
export async function planProgressByAssignment(
  db: Db,
  userId: ObjectId,
  assignmentIds: ObjectId[],
): Promise<Map<string, { done: number; total: number }>> {
  if (!assignmentIds.length) return new Map();
  // Only one version per assignment is kept, so every task counts.
  const rows = await tasks(db)
    .aggregate<{ _id: ObjectId; total: number; done: number }>([
      { $match: { userId, assignmentId: { $in: assignmentIds } } },
      {
        $group: {
          _id: "$assignmentId",
          total: { $sum: 1 },
          done: { $sum: { $cond: [{ $eq: ["$status", "done"] }, 1, 0] } },
        },
      },
    ])
    .toArray();
  return new Map(rows.map((r) => [r._id.toHexString(), { done: r.done, total: r.total }]));
}

export function setTaskStatus(
  db: Db,
  userId: ObjectId,
  taskId: ObjectId,
  status: AgentTaskStatus,
  now = new Date(),
): Promise<AgentTaskDoc | null> {
  return tasks(db).findOneAndUpdate(
    { _id: taskId, userId },
    { $set: { status, updatedAt: now, completedAt: status === "done" ? now : null } },
    { returnDocument: "after" },
  );
}

/** Deletes the student's LangGraph threads (checkpoints are keyed by thread, not by user). */
export async function deleteAgentThreads(db: Db, userId: ObjectId): Promise<number> {
  const threadIds = await executions(db).distinct("threadId", { userId });
  if (!threadIds.length) return 0;
  let deleted = 0;
  for (const name of CHECKPOINT_COLLECTIONS) {
    deleted += (await db.collection(name).deleteMany({ thread_id: { $in: threadIds } }))
      .deletedCount;
  }
  return deleted;
}

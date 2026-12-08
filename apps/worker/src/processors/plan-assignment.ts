import {
  AiEngineError,
  type PlanResumeRequest,
  type PlanRunRequest,
  type PlanRunResult,
} from "@acadely/ai-client";
import {
  completeExecution,
  failExecution,
  getAssignment,
  interruptExecution,
  listVerifiedRequirements,
  planProgress,
  recordAudit,
  requeueExecution,
  startExecution,
  type AgentExecutionDoc,
} from "@acadely/database";
import type { PlanJob, ResumePlanJob } from "@acadely/queue";
import { ObjectId, type Db } from "mongodb";

export interface PlanDeps {
  db: Db;
  planRun: (req: PlanRunRequest) => Promise<PlanRunResult>;
  planResume: (req: PlanResumeRequest) => Promise<PlanRunResult>;
  now?: () => Date;
}

export type PlanOutcome =
  | { status: "completed"; outcome: NonNullable<AgentExecutionDoc["outcome"]>; tasks: number }
  | { status: "interrupted" }
  | { status: "skipped"; reason: "run_not_active" }
  | { status: "failed"; category: string }
  /** Temporary (engine or model down); the queue retries and the run continues from its checkpoint. */
  | { status: "retry"; category: string };

/** Stores what the engine returned: a pause for approval, or a finished plan. */
async function applyResult(
  db: Db,
  execution: AgentExecutionDoc,
  result: PlanRunResult,
  now: Date,
): Promise<PlanOutcome> {
  const report = {
    steps: result.steps,
    notes: result.notes,
    model: result.model,
    promptVersion: result.prompt_version,
  };
  if (result.status === "interrupted") {
    if (!result.approval) throw new Error("interrupted run without an approval prompt");
    await interruptExecution(
      db,
      execution,
      report,
      {
        message: result.approval.message,
        done: result.approval.done,
        total: result.approval.total,
        newTasks: result.approval.new_tasks,
      },
      now,
    );
    await recordAudit(db, {
      userId: execution.userId,
      action: "plan.approval_requested",
      actor: "agent",
      relatedEntityId: execution.assignmentId,
      metadata: { executionId: execution._id.toHexString(), action: "replace_plan" },
    });
    return { status: "interrupted" };
  }
  const done = await completeExecution(
    db,
    execution,
    {
      status: result.status,
      tasks: result.tasks.map((t) => ({
        title: t.title,
        requirementIds: t.requirement_ids,
        dependsOn: t.depends_on,
        taskType: t.task_type,
        origin: t.origin,
      })),
      ...report,
    },
    now,
  );
  await recordAudit(db, {
    userId: execution.userId,
    action: done.outcome === "kept_existing" ? "plan.kept" : `plan.${done.outcome}`,
    actor: "agent",
    relatedEntityId: execution.assignmentId,
    metadata: {
      executionId: execution._id.toHexString(),
      tasks: done.tasks,
      required: result.tasks.filter((t) => t.task_type === "required").length,
      model: result.model,
    },
  });
  return { status: "completed", ...done };
}

async function callEngine(
  db: Db,
  execution: AgentExecutionDoc,
  call: () => Promise<PlanRunResult>,
  finalAttempt: boolean,
  now: () => Date,
): Promise<PlanOutcome> {
  let result: PlanRunResult;
  try {
    result = await call();
  } catch (err) {
    if (!(err instanceof AiEngineError)) throw err;
    if (err.retryable && !finalAttempt) {
      await requeueExecution(db, execution.userId, execution._id, err.category);
      return { status: "retry", category: err.category };
    }
    return fail(db, execution, err.category, now());
  }
  return applyResult(db, execution, result, now());
}

async function fail(
  db: Db,
  execution: AgentExecutionDoc,
  category: string,
  now: Date,
): Promise<PlanOutcome> {
  await failExecution(db, execution.userId, execution._id, category, now);
  await recordAudit(db, {
    userId: execution.userId,
    action: "plan.failed",
    actor: "agent",
    relatedEntityId: execution.assignmentId,
    metadata: { category },
  });
  return { status: "failed", category };
}

/**
 * Starts a planning run, or continues it after a failure: the engine resumes the same thread
 * from its last checkpoint, so a step that finished isn't repeated.
 */
export async function runPlanJob(
  job: PlanJob,
  deps: PlanDeps,
  finalAttempt: boolean,
): Promise<PlanOutcome> {
  const { db } = deps;
  const now = () => deps.now?.() ?? new Date();
  const userId = new ObjectId(job.userId);
  const execution = await startExecution(db, userId, new ObjectId(job.executionId), now());
  if (!execution) return { status: "skipped", reason: "run_not_active" };

  const assignment = await getAssignment(db, userId, execution.assignmentId);
  if (!assignment) return fail(db, execution, "assignment_missing", now());
  const requirements = await listVerifiedRequirements(db, userId, execution.analysisId);
  if (!requirements.length) return fail(db, execution, "no_verified_requirements", now());
  const existing = await planProgress(db, userId, assignment._id);

  return callEngine(
    db,
    execution,
    () =>
      deps.planRun({
        thread_id: execution.threadId,
        user_id: job.userId,
        assignment_id: assignment._id.toHexString(),
        title: assignment.title,
        requirements: requirements.map((r) => ({
          id: r._id.toHexString(),
          text: r.requirementText,
          type: r.requirementType,
        })),
        existing_plan: existing.tasks ? existing : null,
      }),
    finalAttempt,
    now,
  );
}

/** Continues a paused run with the student's decision (already stored by the web app). */
export async function resumePlanJob(
  job: ResumePlanJob,
  deps: PlanDeps,
  finalAttempt: boolean,
): Promise<PlanOutcome> {
  const { db } = deps;
  const now = () => deps.now?.() ?? new Date();
  const userId = new ObjectId(job.userId);
  const execution = await startExecution(db, userId, new ObjectId(job.executionId), now(), [
    "interrupted",
    "queued",
    "running",
  ]);
  if (!execution) return { status: "skipped", reason: "run_not_active" };
  return callEngine(
    db,
    execution,
    () =>
      deps.planResume({
        thread_id: execution.threadId,
        user_id: job.userId,
        decision: job.decision,
      }),
    finalAttempt,
    now,
  );
}

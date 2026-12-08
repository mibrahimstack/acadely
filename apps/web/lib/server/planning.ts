import "server-only";
import {
  createPlanExecution,
  getAssignmentAnalysis,
  listVerifiedRequirements,
  type AgentExecutionDoc,
  type ApprovalRequestDoc,
  type AssignmentDoc,
} from "@acadely/database";
import { agentJobNames, agentJobOptions, planJobId, resumePlanJobId } from "@acadely/queue";
import type { Db } from "mongodb";
import { agentQueue } from "./redis";

export type PlanRequest =
  | { ok: true; execution: AgentExecutionDoc; created: boolean }
  | { ok: false; reason: "analysis_required" | "no_verified_requirements" };

/**
 * Creates (or reuses) the assignment's active planning run and queues it for the worker.
 * A plan is built only from the latest completed analysis's verified requirements; without
 * one there is nothing evidence-backed to plan from. Idempotent: while a run is active (queued,
 * running or waiting for approval) that run is returned, and the job id is derived from it.
 * Throws if the queue is unreachable (the caller answers 502).
 */
export async function requestPlan(db: Db, assignment: AssignmentDoc): Promise<PlanRequest> {
  const { completed } = await getAssignmentAnalysis(db, assignment.userId, assignment._id);
  if (!completed) return { ok: false, reason: "analysis_required" };
  const verified = await listVerifiedRequirements(db, assignment.userId, completed.run._id);
  if (!verified.length) return { ok: false, reason: "no_verified_requirements" };
  const { execution, created } = await createPlanExecution(db, {
    assignment,
    analysisId: completed.run._id,
  });
  // Re-adding a queued run is safe (same job id) and recovers a run whose first enqueue failed.
  if (execution.executionStatus === "queued") await enqueuePlan(execution);
  return { ok: true, execution, created };
}

export async function enqueuePlan(execution: AgentExecutionDoc): Promise<void> {
  const executionId = execution._id.toHexString();
  await agentQueue().add(
    agentJobNames.plan,
    { userId: execution.userId.toHexString(), executionId },
    { jobId: planJobId(executionId), ...agentJobOptions },
  );
}

/** Queues the paused run to continue with the student's decision. */
export async function enqueueResume(approval: ApprovalRequestDoc): Promise<void> {
  if (approval.status !== "approved" && approval.status !== "rejected") return;
  const approvalId = approval._id.toHexString();
  await agentQueue().add(
    agentJobNames.resume,
    {
      userId: approval.userId.toHexString(),
      executionId: approval.executionId.toHexString(),
      approvalId,
      decision: approval.status,
    },
    { jobId: resumePlanJobId(approvalId), ...agentJobOptions },
  );
}

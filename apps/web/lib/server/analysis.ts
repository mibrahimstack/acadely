import "server-only";
import { createAiEngineClient, type AiEngineClient } from "@acadely/ai-client";
import {
  createAnalysisRun,
  type AssignmentAnalysisDoc,
  type AssignmentDoc,
} from "@acadely/database";
import { analysisJobId, analysisJobNames, analysisJobOptions } from "@acadely/queue";
import type { Db } from "mongodb";
import { serverEnv } from "./env";
import { analysisQueue } from "./redis";

let engine: AiEngineClient | undefined;

/** The AI engine's internal API (service token from the server environment). */
export function aiEngine(): AiEngineClient {
  const env = serverEnv();
  engine ??= createAiEngineClient({ baseUrl: env.AI_ENGINE_URL, token: env.AI_ENGINE_TOKEN });
  return engine;
}

/**
 * Creates (or reuses) the assignment's active analysis run and queues it for the worker.
 * Idempotent: a second request while one is queued or running returns that run, and the job
 * id is derived from the run, so it's never queued twice.
 */
export async function requestAnalysis(
  db: Db,
  assignment: AssignmentDoc,
): Promise<{ run: AssignmentAnalysisDoc; created: boolean }> {
  const result = await createAnalysisRun(db, { assignment, trigger: "student" });
  const analysisId = result.run._id.toHexString();
  await analysisQueue().add(
    analysisJobNames.analyze,
    { userId: assignment.userId.toHexString(), analysisId },
    { jobId: analysisJobId(analysisId), ...analysisJobOptions },
  );
  return result;
}

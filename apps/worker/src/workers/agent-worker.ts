import { createAiEngineClient } from "@acadely/ai-client";
import { failExecution, getDb } from "@acadely/database";
import {
  agentJobNames,
  bullConnection,
  queueNames,
  type PlanJob,
  type ResumePlanJob,
} from "@acadely/queue";
import { UnrecoverableError, Worker, type Job } from "bullmq";
import { ObjectId } from "mongodb";
import type { WorkerEnv } from "../config";
import type { Logger } from "../logger";
import { resumePlanJob, runPlanJob, type PlanDeps } from "../processors/plan-assignment";

type AgentJob = PlanJob | ResumePlanJob;

/**
 * Consumes the `agent` queue (planning runs and their resumptions). Concurrency 1, like
 * analyses: the local model uses most of the CPU and memory.
 */
export function startAgentWorker(env: WorkerEnv, log: Logger): Worker<AgentJob> {
  const engine = createAiEngineClient({ baseUrl: env.AI_ENGINE_URL, token: env.AI_ENGINE_TOKEN });

  const processor = async (job: Job<AgentJob>) => {
    const startedAt = Date.now();
    const finalAttempt = job.attemptsMade + 1 >= (job.opts.attempts ?? 1);
    const deps: PlanDeps = {
      db: await getDb(env.MONGODB_URI, env.MONGODB_DB),
      planRun: (r) => engine.planRun(r),
      planResume: (r) => engine.planResume(r),
    };
    let outcome;
    if (job.name === agentJobNames.plan) {
      outcome = await runPlanJob(job.data, deps, finalAttempt);
    } else if (job.name === agentJobNames.resume && "decision" in job.data) {
      outcome = await resumePlanJob(job.data, deps, finalAttempt);
    } else {
      throw new UnrecoverableError(`Unknown agent job: ${job.name}`);
    }
    // Ids, outcome and category only; never assignment text or model output.
    log.info(
      {
        jobId: job.id,
        job: job.name,
        userId: job.data.userId,
        executionId: job.data.executionId,
        outcome: outcome.status,
        ...("outcome" in outcome ? { result: outcome.outcome, tasks: outcome.tasks } : {}),
        ...("category" in outcome ? { category: outcome.category } : {}),
        ms: Date.now() - startedAt,
      },
      "agent job finished",
    );
    if (outcome.status === "retry")
      throw new Error(`Retryable planning failure: ${outcome.category}`);
    return outcome;
  };

  const worker = new Worker<AgentJob>(queueNames.agent, processor, {
    connection: bullConnection(env.REDIS_URL),
    concurrency: 1,
  });
  worker.on("failed", (job, err) => {
    log.warn(
      { jobId: job?.id, attemptsMade: job?.attemptsMade, err: err.message },
      "agent job attempt failed",
    );
    // An unexpected error on the last attempt: close the run so the student can start again.
    const exhausted =
      job && (job.attemptsMade >= (job.opts.attempts ?? 1) || err instanceof UnrecoverableError);
    if (
      job &&
      exhausted &&
      ObjectId.isValid(job.data.executionId) &&
      ObjectId.isValid(job.data.userId)
    ) {
      void getDb(env.MONGODB_URI, env.MONGODB_DB)
        .then((db) =>
          failExecution(
            db,
            new ObjectId(job.data.userId),
            new ObjectId(job.data.executionId),
            "internal_error",
          ),
        )
        .catch((e: unknown) =>
          log.error(
            { jobId: job.id, err: (e as Error).message },
            "couldn't mark planning run failed",
          ),
        );
    }
  });
  return worker;
}

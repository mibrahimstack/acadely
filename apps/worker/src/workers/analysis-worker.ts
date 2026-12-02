import { createAiEngineClient } from "@acadely/ai-client";
import { failAnalysisRun, getDb } from "@acadely/database";
import { analysisJobNames, bullConnection, queueNames, type AnalysisJob } from "@acadely/queue";
import { UnrecoverableError, Worker, type Job } from "bullmq";
import { ObjectId } from "mongodb";
import type { WorkerEnv } from "../config";
import type { Logger } from "../logger";
import { runAnalysis } from "../processors/analyze-assignment";

/**
 * Consumes the `analysis` queue. Concurrency 1: the local model uses most of the CPU and
 * memory, so analyses run one at a time.
 */
export function startAnalysisWorker(env: WorkerEnv, log: Logger): Worker<AnalysisJob> {
  const engine = createAiEngineClient({ baseUrl: env.AI_ENGINE_URL, token: env.AI_ENGINE_TOKEN });

  const processor = async (job: Job<AnalysisJob>) => {
    if (job.name !== analysisJobNames.analyze)
      throw new UnrecoverableError(`Unknown analysis job: ${job.name}`);
    const startedAt = Date.now();
    const finalAttempt = job.attemptsMade + 1 >= (job.opts.attempts ?? 1);
    const outcome = await runAnalysis(
      job.data,
      { db: await getDb(env.MONGODB_URI, env.MONGODB_DB), analyze: (r) => engine.analyze(r) },
      finalAttempt,
    );
    // Ids, outcome and category only; never assignment text or model output.
    log.info(
      {
        jobId: job.id,
        userId: job.data.userId,
        analysisId: job.data.analysisId,
        outcome: outcome.status,
        ...("outcome" in outcome ? { result: outcome.outcome, applied: outcome.applied } : {}),
        ...("category" in outcome ? { category: outcome.category } : {}),
        ms: Date.now() - startedAt,
      },
      "analysis finished",
    );
    if (outcome.status === "retry")
      throw new Error(`Retryable analysis failure: ${outcome.category}`);
    return outcome;
  };

  const worker = new Worker<AnalysisJob>(queueNames.analysis, processor, {
    connection: bullConnection(env.REDIS_URL),
    // BullMQ renews the job lock while the (I/O-bound) call waits, so long analyses are safe.
    concurrency: 1,
  });
  worker.on("failed", (job, err) => {
    log.warn(
      { jobId: job?.id, attemptsMade: job?.attemptsMade, err: err.message },
      "analysis job attempt failed",
    );
    // An unexpected error (e.g. database) on the last attempt: close the run so the student
    // sees a failure and can start a new analysis, instead of a run that stays "running".
    const exhausted =
      job && (job.attemptsMade >= (job.opts.attempts ?? 1) || err instanceof UnrecoverableError);
    if (
      job &&
      exhausted &&
      ObjectId.isValid(job.data.analysisId) &&
      ObjectId.isValid(job.data.userId)
    ) {
      void getDb(env.MONGODB_URI, env.MONGODB_DB)
        .then((db) =>
          failAnalysisRun(
            db,
            new ObjectId(job.data.userId),
            new ObjectId(job.data.analysisId),
            "internal_error",
          ),
        )
        .catch((e: unknown) =>
          log.error({ jobId: job.id, err: (e as Error).message }, "couldn't mark analysis failed"),
        );
    }
  });
  return worker;
}

import { createAiEngineClient } from "@acadely/ai-client";
import { getDb } from "@acadely/database";
import { bullConnection, indexJobNames, queueNames, type IndexJob } from "@acadely/queue";
import { UnrecoverableError, Worker, type Job } from "bullmq";
import type { WorkerEnv } from "../config";
import type { Logger } from "../logger";
import { runIndexSources } from "../processors/index-sources";

/**
 * Consumes index jobs on the `documents` queue. Concurrency 1: embedding uses the same CPU
 * as the local model. Engine or Qdrant errors throw, so BullMQ retries with backoff.
 */
export function startIndexWorker(env: WorkerEnv, log: Logger): Worker<IndexJob> {
  const engine = createAiEngineClient({ baseUrl: env.AI_ENGINE_URL, token: env.AI_ENGINE_TOKEN });

  const processor = async (job: Job<IndexJob>) => {
    if (job.name !== indexJobNames.reconcile)
      throw new UnrecoverableError(`Unknown documents job: ${job.name}`);
    const startedAt = Date.now();
    const outcome = await runIndexSources(job.data, {
      db: await getDb(env.MONGODB_URI, env.MONGODB_DB),
      info: () => engine.indexInfo(),
      index: (req) => engine.indexSource(req),
      remove: (userId, sourceId) => engine.indexDelete(userId, sourceId),
    });
    // Ids and counts only; never source text.
    log.info(
      { jobId: job.id, userId: job.data.userId, ...outcome, ms: Date.now() - startedAt },
      "indexing finished",
    );
    return outcome;
  };

  const worker = new Worker<IndexJob>(queueNames.documents, processor, {
    connection: bullConnection(env.REDIS_URL),
    concurrency: 1,
  });
  worker.on("failed", (job, err) =>
    log.warn(
      { jobId: job?.id, attemptsMade: job?.attemptsMade, err: err.message },
      "index job attempt failed",
    ),
  );
  return worker;
}

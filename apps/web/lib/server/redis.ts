import "server-only";
import {
  bullConnection,
  queueNames,
  type AnalysisJob,
  type ClassroomSyncJob,
  type PlanJob,
  type ResumePlanJob,
} from "@acadely/queue";
import { Queue } from "bullmq";
import { Redis } from "ioredis";
import { serverEnv } from "./env";

/** One Redis client and one sync-queue producer per server process (cached across HMR). */
const g = globalThis as unknown as {
  __acadelyRedis?: Redis;
  __acadelySyncQueue?: Queue<ClassroomSyncJob>;
  __acadelyAnalysisQueue?: Queue<AnalysisJob>;
  __acadelyAgentQueue?: Queue<PlanJob | ResumePlanJob>;
};

export function redis(): Redis {
  g.__acadelyRedis ??= new Redis(serverEnv().REDIS_URL, {
    maxRetriesPerRequest: 1,
    enableOfflineQueue: false,
    lazyConnect: false,
  });
  g.__acadelyRedis.on("error", () => {
    // Reported through health checks and the callers' error handling; not logged per retry.
  });
  return g.__acadelyRedis;
}

export function syncQueue(): Queue<ClassroomSyncJob> {
  g.__acadelySyncQueue ??= new Queue<ClassroomSyncJob>(queueNames.sync, {
    connection: bullConnection(serverEnv().REDIS_URL),
  });
  return g.__acadelySyncQueue;
}

export function analysisQueue(): Queue<AnalysisJob> {
  g.__acadelyAnalysisQueue ??= new Queue<AnalysisJob>(queueNames.analysis, {
    connection: bullConnection(serverEnv().REDIS_URL),
  });
  return g.__acadelyAnalysisQueue;
}

export function agentQueue(): Queue<PlanJob | ResumePlanJob> {
  g.__acadelyAgentQueue ??= new Queue<PlanJob | ResumePlanJob>(queueNames.agent, {
    connection: bullConnection(serverEnv().REDIS_URL),
  });
  return g.__acadelyAgentQueue;
}

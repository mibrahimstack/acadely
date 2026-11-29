import "server-only";
import { pingMongo } from "@acadely/database";
import { pingRedis } from "@acadely/queue";
import { summarizeHealth, type HealthReport } from "@acadely/shared-types";
import { serverEnv } from "./env";

const AI_ENGINE_TIMEOUT_MS = 2_000;

async function pingAiEngine(baseUrl: string): Promise<boolean> {
  try {
    const res = await fetch(new URL("/v1/health", baseUrl), {
      signal: AbortSignal.timeout(AI_ENGINE_TIMEOUT_MS),
      cache: "no-store",
    });
    return res.ok;
  } catch {
    return false;
  }
}

export async function checkHealth(): Promise<HealthReport> {
  const env = serverEnv();
  const [mongo, redis, aiEngine] = await Promise.all([
    pingMongo(env.MONGODB_URI, env.MONGODB_DB),
    pingRedis(env.REDIS_URL),
    pingAiEngine(env.AI_ENGINE_URL),
  ]);
  return summarizeHealth({
    mongo: mongo ? "ok" : "down",
    redis: redis ? "ok" : "down",
    aiEngine: aiEngine ? "ok" : "down",
  });
}

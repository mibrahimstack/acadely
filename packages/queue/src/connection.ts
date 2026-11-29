import { Redis } from "ioredis";

/**
 * BullMQ connection options from a redis:// URL.
 * `maxRetriesPerRequest: null` is what BullMQ requires for blocking worker connections.
 */
export function bullConnection(redisUrl: string) {
  return { url: redisUrl, maxRetriesPerRequest: null };
}

/** Returns true when Redis answers PING within the timeout. Never throws. */
export async function pingRedis(redisUrl: string, timeoutMs = 2_000): Promise<boolean> {
  const client = new Redis(redisUrl, {
    lazyConnect: true,
    connectTimeout: timeoutMs,
    maxRetriesPerRequest: 0,
    retryStrategy: () => null,
    enableOfflineQueue: false,
  });
  client.on("error", () => {
    // Swallowed: the boolean result is the report; callers log the category.
  });
  try {
    await client.connect();
    return (await client.ping()) === "PONG";
  } catch {
    return false;
  } finally {
    client.disconnect();
  }
}

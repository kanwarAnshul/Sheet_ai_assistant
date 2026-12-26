import { Redis } from "ioredis";

/**
 * Shared Redis connection factory. BullMQ requires `maxRetriesPerRequest: null`
 * for blocking commands; failing commands surface as request errors, and
 * callers (rate limiter) fail open when Redis is unavailable.
 */
export function createRedisConnection(redisUrl: string): Redis {
  return new Redis(redisUrl, {
    maxRetriesPerRequest: null,
    enableOfflineQueue: true,
  });
}

export async function pingRedis(redis: Redis, timeoutMs = 1500): Promise<boolean> {
  try {
    const pong = await Promise.race([
      redis.ping(),
      new Promise<null>((resolve) => setTimeout(() => resolve(null), timeoutMs)),
    ]);
    return pong === "PONG";
  } catch {
    return false;
  }
}

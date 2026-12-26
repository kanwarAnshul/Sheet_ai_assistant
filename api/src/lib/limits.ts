import type { NextFunction, Response } from "express";
import type { Redis } from "ioredis";
import type { AuthenticatedRequest } from "./auth";
import { HttpError } from "./errors";

interface RateBucket {
  count: number;
  resetAt: number;
}

export function createUserRateLimiter(maxPerMinute: number) {
  const buckets = new Map<string, RateBucket>();
  const windowMs = 60_000;

  return (req: AuthenticatedRequest, _res: Response, next: NextFunction) => {
    const key = req.user?.id ?? req.ip ?? "anonymous";
    const now = Date.now();
    const current = buckets.get(key);

    if (!current || current.resetAt <= now) {
      buckets.set(key, { count: 1, resetAt: now + windowMs });
      next();
      return;
    }

    if (current.count >= maxPerMinute) {
      next(
        new HttpError(
          429,
          "Too many requests. Please wait a moment and try again.",
          "RATE_LIMITED"
        )
      );
      return;
    }

    current.count += 1;
    next();
  };
}

/**
 * Shared (Redis) fixed-window limiter so limits hold across API replicas.
 * Fails open if Redis is unreachable — availability over strict limiting.
 */
export function createRedisRateLimiter(redis: Redis, maxPerMinute: number) {
  return async (req: AuthenticatedRequest, _res: Response, next: NextFunction) => {
    try {
      const id = req.user?.id ?? req.ip ?? "anonymous";
      const window = Math.floor(Date.now() / 60_000);
      const key = `sheetagent:rl:${id}:${window}`;
      const count = await redis.incr(key);
      if (count === 1) {
        await redis.expire(key, 70);
      }
      if (count > maxPerMinute) {
        next(
          new HttpError(
            429,
            "Too many requests. Please wait a moment and try again.",
            "RATE_LIMITED"
          )
        );
        return;
      }
      next();
    } catch {
      next();
    }
  };
}

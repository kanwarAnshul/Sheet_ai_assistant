import type { NextFunction, Response } from "express";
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

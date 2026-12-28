import compression from "compression";
import cors from "cors";
import express, { type NextFunction, type Request, type Response } from "express";
import { createModelAdapter, type ModelAdapter } from "./agent/adapter";
import {
  CloudRunJobTaskRunner,
  LocalTaskRunner,
  RedisTaskRunner,
  type TaskRunner,
} from "./agent/task-runner";
import { createAuthMiddleware } from "./lib/auth";
import type { AppEnv } from "./lib/env";
import { isHttpError } from "./lib/errors";
import { createRedisRateLimiter, createUserRateLimiter } from "./lib/limits";
import { createRedisConnection, pingRedis } from "./lib/redis";
import type { DataStore } from "./lib/supabase";
import { createAdminRouter } from "./routes/admin";
import { createAuthRouter } from "./routes/auth";
import { createFilesRouter } from "./routes/files";
import { createMeRouter } from "./routes/me";
import { createFileTasksRouter, createTasksRouter } from "./routes/tasks";
import { createWorkflowsRouter } from "./routes/workflows";

export function createApp(deps: {
  store: DataStore;
  env: AppEnv;
  modelAdapter?: ModelAdapter;
  taskRunner?: TaskRunner;
}) {
  const { store, env } = deps;
  // Memoized so fallback state (sticky model, quota cooldowns, retired-model
  // disables) persists across tasks instead of re-probing a dead model per run.
  let cachedAdapter: ModelAdapter | undefined;
  const getAdapter = () =>
    deps.modelAdapter ?? (cachedAdapter ??= createModelAdapter(env));

  // Scaled mode (REDIS_URL set): jobs run in worker processes via Redis.
  // Local mode (dev/tests): runs execute in-process through the local runner.
  const redis = env.redisUrl ? createRedisConnection(env.redisUrl) : undefined;
  const runner: TaskRunner =
    deps.taskRunner ??
    (env.workerMode === "cloudrun-job" && env.redisUrl && env.cloudRunJobName
      ? new CloudRunJobTaskRunner(env.redisUrl, env.cloudRunJobName)
      : env.redisUrl
        ? new RedisTaskRunner(env.redisUrl)
        : new LocalTaskRunner({
          store,
          getAdapter,
          timeoutMs: env.agentRunTimeoutMs,
          asyncFireAndForget: env.localRunnerAsync,
        }));

  const app = express();
  const startedAt = Date.now();
  let httpRequestsTotal = 0;
  let httpErrorsTotal = 0;

  app.disable("x-powered-by");
  app.use((_req, res, next) => {
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("X-Frame-Options", "DENY");
    res.setHeader("Referrer-Policy", "no-referrer");
    res.setHeader("Permissions-Policy", "camera=(), microphone=(), geolocation=()");
    next();
  });
  app.use((_req, res, next) => {
    res.on("finish", () => {
      httpRequestsTotal += 1;
      if (res.statusCode >= 500) httpErrorsTotal += 1;
    });
    next();
  });
  app.use(
    cors({
      origin: env.corsOrigin.split(",").map((origin) => origin.trim()),
      credentials: true,
    })
  );
  // Compress large responses (preview tables, exports, SSE-compatible JSON)
  app.use(compression({ threshold: 1024 }));
  app.use(express.json({ limit: "2mb" }));

  // Public health check (reveals no secrets or user data)
  app.get("/health", (_req, res) => {
    res.json({ status: "ok", service: "sheetagent-api" });
  });

  // Readiness: process up + backing dependencies reachable (for orchestrators/LB)
  app.get("/ready", async (_req, res) => {
    if (!redis) {
      res.json({ status: "ready", redis: "disabled" });
      return;
    }
    const ok = await pingRedis(redis);
    res.status(ok ? 200 : 503).json({ status: ok ? "ready" : "not-ready", redis: ok ? "ok" : "down" });
  });

  // Minimal Prometheus-style metrics (no user data)
  app.get("/metrics", (_req, res) => {
    res.setHeader("Content-Type", "text/plain; version=0.0.4");
    res.send(
      [
        "# TYPE http_requests_total counter",
        `http_requests_total ${httpRequestsTotal}`,
        "# TYPE http_errors_total counter",
        `http_errors_total ${httpErrorsTotal}`,
        "# TYPE process_uptime_seconds gauge",
        `process_uptime_seconds ${Math.floor((Date.now() - startedAt) / 1000)}`,
        "",
      ].join("\n")
    );
  });

  // Public self-service sign-up (creates a 'member' profile via the store)
  app.use("/auth", createAuthRouter(store));

  // Everything below requires a valid Supabase token + invited profile + rate limit
  const requireAuth = createAuthMiddleware(store);
  const rateLimit = redis
    ? createRedisRateLimiter(redis, env.rateLimitPerMinute)
    : createUserRateLimiter(env.rateLimitPerMinute);

  app.use("/me", requireAuth, rateLimit, createMeRouter());
  app.use(
    "/files",
    requireAuth,
    rateLimit,
    createFileTasksRouter({ store, env, runner }),
    createFilesRouter(store, env)
  );
  app.use(
    "/tasks",
    requireAuth,
    rateLimit,
    createTasksRouter({ store, env, runner })
  );
  app.use(
    "/workflows",
    requireAuth,
    rateLimit,
    createWorkflowsRouter({ store, env, runner })
  );
  app.use("/admin", requireAuth, rateLimit, createAdminRouter(store, env));

  // 404 handler
  app.use((_req, res) => {
    res.status(404).json({ error: "Route not found", code: "NOT_FOUND" });
  });

  // Global error handler
  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (isHttpError(err)) {
      res.status(err.status).json({
        error: err.message,
        code: err.code,
        ...(err.details ? { details: err.details } : {}),
      });
      return;
    }

    console.error("[api] unexpected error:", err);
    res.status(500).json({ error: "Internal server error", code: "INTERNAL_ERROR" });
  });

  return app;
}

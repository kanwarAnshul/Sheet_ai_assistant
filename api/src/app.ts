import cors from "cors";
import express, { type NextFunction, type Request, type Response } from "express";
import { createModelAdapter, type ModelAdapter } from "./agent/adapter";
import { TaskRegistry } from "./agent/registry";
import { createAuthMiddleware } from "./lib/auth";
import type { AppEnv } from "./lib/env";
import { isHttpError } from "./lib/errors";
import { createUserRateLimiter } from "./lib/limits";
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
  registry?: TaskRegistry;
}) {
  const { store, env } = deps;
  const registry = deps.registry ?? new TaskRegistry();
  // Memoized so fallback state (sticky model, quota cooldowns, retired-model
  // disables) persists across tasks instead of re-probing a dead model per run.
  let cachedAdapter: ModelAdapter | undefined;
  const getAdapter = () =>
    deps.modelAdapter ??
    (cachedAdapter ??= createModelAdapter(env));
  const app = express();

  app.disable("x-powered-by");
  app.use(
    cors({
      origin: env.corsOrigin.split(",").map((origin) => origin.trim()),
      credentials: true,
    })
  );
  app.use(express.json({ limit: "2mb" }));

  // Public health check (reveals no secrets or user data)
  app.get("/health", (_req, res) => {
    res.json({ status: "ok", service: "sheetagent-api" });
  });

  // Public self-service sign-up (creates a 'member' profile via the store)
  app.use("/auth", createAuthRouter(store));

  // Everything below requires a valid Supabase token + invited profile + rate limit
  const requireAuth = createAuthMiddleware(store);
  const rateLimit = createUserRateLimiter(env.rateLimitPerMinute);

  app.use("/me", requireAuth, rateLimit, createMeRouter());
  app.use(
    "/files",
    requireAuth,
    rateLimit,
    createFileTasksRouter({ store, env, registry, getAdapter }),
    createFilesRouter(store, env)
  );
  app.use(
    "/tasks",
    requireAuth,
    rateLimit,
    createTasksRouter({ store, env, registry, getAdapter })
  );
  app.use(
    "/workflows",
    requireAuth,
    rateLimit,
    createWorkflowsRouter({ store, env, registry })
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

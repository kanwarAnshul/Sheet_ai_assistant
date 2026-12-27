import { Router, type NextFunction, type Response } from "express";
import { inviteUserSchema, userIdParamSchema } from "@sheetagent/shared";
import type { AuthenticatedRequest } from "../lib/auth";
import type { AppEnv } from "../lib/env";
import { HttpError } from "../lib/errors";
import type { DataStore } from "../lib/supabase";

function requireAdmin(req: AuthenticatedRequest, _res: Response, next: NextFunction) {
  if (!req.user || req.user.role !== "admin") {
    next(new HttpError(403, "Admin access is required.", "ADMIN_REQUIRED"));
    return;
  }
  next();
}

export function createAdminRouter(store: DataStore, env: AppEnv) {
  const router = Router();
  router.use(requireAdmin);

  // GET /admin/users - list invited users and current limits
  router.get("/users", async (_req, res, next) => {
    try {
      const users = await store.listProfiles();
      res.json({
        users,
        limits: {
          maxFileSizeMb: Math.round(env.maxFileSizeBytes / (1024 * 1024)),
          maxRows: env.maxRows,
          rateLimitPerMinute: env.rateLimitPerMinute,
        },
      });
    } catch (err) {
      next(err);
    }
  });

  // POST /admin/invites - invite a user via Supabase Auth and create a profile row
  router.post("/invites", async (req, res, next) => {
    try {
      const parsed = inviteUserSchema.safeParse(req.body);
      if (!parsed.success) {
        throw new HttpError(
          400,
          "Invalid invite request.",
          "VALIDATION_ERROR",
          parsed.error.flatten()
        );
      }

      const invited = await store.inviteUser(parsed.data);
      res.status(201).json({ user: invited });
    } catch (err) {
      next(err);
    }
  });

  // DELETE /admin/users/:id - remove a user (prevents deleting yourself)
  router.delete("/users/:id", async (req: AuthenticatedRequest, res, next) => {
    try {
      const idResult = userIdParamSchema.safeParse(req.params);
      if (!idResult.success) {
        throw new HttpError(400, "Invalid user ID.", "VALIDATION_ERROR");
      }
      if (idResult.data.id === req.user!.id) {
        throw new HttpError(
          400,
          "You cannot remove your own admin account.",
          "CANNOT_DELETE_SELF"
        );
      }

      await store.deleteUser(idResult.data.id);
      res.json({ deleted: true, id: idResult.data.id });
    } catch (err) {
      next(err);
    }
  });

  // GET /admin/logs - recent activity log across tasks (never includes raw cell values)
  router.get("/logs", async (_req, res, next) => {
    try {
      const logs = await store.listActivityLogs(50);
      res.json({ logs });
    } catch (err) {
      next(err);
    }
  });

  return router;
}

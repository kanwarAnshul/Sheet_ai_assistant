import { Router } from "express";
import type { AuthenticatedRequest } from "../lib/auth";

export function createMeRouter() {
  const router = Router();

  router.get("/", (req: AuthenticatedRequest, res) => {
    res.json({ user: req.user });
  });

  return router;
}

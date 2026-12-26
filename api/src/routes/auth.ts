import { Router } from "express";
import { signUpSchema } from "@sheetagent/shared";
import { HttpError } from "../lib/errors";
import { createUserRateLimiter } from "../lib/limits";
import type { DataStore } from "../lib/supabase";

export function createAuthRouter(store: DataStore) {
  const router = Router();

  // POST /auth/signup - public self-service registration.
  // Creates a confirmed Supabase auth user (via the service-role admin API,
  // so dashboard public signups stay disabled) plus a 'member' profile.
  // Rate-limited per IP since there is no authenticated user yet.
  router.post("/signup", createUserRateLimiter(10), async (req, res, next) => {
    try {
      const bodyResult = signUpSchema.safeParse(req.body);
      if (!bodyResult.success) {
        throw new HttpError(
          400,
          "Invalid sign-up details.",
          "VALIDATION_ERROR",
          bodyResult.error.flatten()
        );
      }

      const user = await store.signUpUser({
        email: bodyResult.data.email.toLowerCase(),
        name: bodyResult.data.name,
        password: bodyResult.data.password,
      });

      res.status(201).json({ user });
    } catch (err) {
      next(err);
    }
  });

  return router;
}

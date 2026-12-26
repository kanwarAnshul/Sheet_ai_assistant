import type { NextFunction, Request, Response } from "express";
import type { Profile } from "@sheetagent/shared";
import { HttpError } from "./errors";
import type { DataStore } from "./supabase";

export interface AuthenticatedRequest extends Request {
  user?: Profile;
}

const TOKEN_CACHE_TTL_MS = 30_000;
const TOKEN_CACHE_MAX = 10_000;

export function createAuthMiddleware(store: DataStore) {
  // Short-lived token -> user cache: avoids a Supabase Auth round-trip on
  // every request when many users hit the API concurrently. Bounded size;
  // revocation lag is at most the TTL.
  const tokenCache = new Map<string, { user: { id: string; email?: string }; expiresAt: number }>();

  return async (req: AuthenticatedRequest, _res: Response, next: NextFunction) => {
    try {
      const header = req.headers.authorization;
      if (!header || !header.startsWith("Bearer ")) {
        throw new HttpError(401, "Missing or invalid Authorization header", "UNAUTHORIZED");
      }

      const token = header.slice("Bearer ".length).trim();
      if (!token) {
        throw new HttpError(401, "Missing access token", "UNAUTHORIZED");
      }

      let authUser = tokenCache.get(token)?.user ?? null;
      if (!authUser || (tokenCache.get(token)?.expiresAt ?? 0) <= Date.now()) {
        authUser = await store.getUserByToken(token);
        if (authUser) {
          if (tokenCache.size >= TOKEN_CACHE_MAX) tokenCache.clear();
          tokenCache.set(token, { user: authUser, expiresAt: Date.now() + TOKEN_CACHE_TTL_MS });
        }
      }
      if (!authUser) {
        throw new HttpError(401, "Invalid or expired session token", "UNAUTHORIZED");
      }

      const profile = await store.getProfile(authUser.id);
      if (!profile) {
        throw new HttpError(
          403,
          "This account is not invited to SheetAgent. Contact an admin.",
          "NOT_INVITED"
        );
      }

      req.user = {
        ...profile,
        email: authUser.email,
      };
      next();
    } catch (err) {
      next(err);
    }
  };
}

export async function assertFileOwnership(
  store: DataStore,
  fileId: string,
  userId: string
) {
  const file = await store.getFileById(fileId);
  if (!file) {
    throw new HttpError(404, "File not found", "NOT_FOUND");
  }
  if (file.owner_id !== userId) {
    // Return 404 or 403; 403 is explicit while leaking no file details.
    throw new HttpError(403, "You do not have access to this file", "FORBIDDEN");
  }
  return file;
}

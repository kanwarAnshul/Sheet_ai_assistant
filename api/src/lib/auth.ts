import type { NextFunction, Request, Response } from "express";
import type { Profile } from "@sheetagent/shared";
import { HttpError } from "./errors";
import type { DataStore } from "./supabase";

export interface AuthenticatedRequest extends Request {
  user?: Profile;
}

export function createAuthMiddleware(store: DataStore) {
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

      const authUser = await store.getUserByToken(token);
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

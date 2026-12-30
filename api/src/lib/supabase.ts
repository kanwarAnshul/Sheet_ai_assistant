import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type {
  AdminLogEntry,
  FileSummary,
  Profile,
  TaskRecord,
  TaskStatus,
  TaskStepRecord,
  UserRole,
  WorkflowRecord,
} from "@sheetagent/shared";
import type { AppEnv } from "./env";
import { HttpError } from "./errors";

export interface StoredVersion {
  id: string;
  file_id: string;
  number: number;
  storage_path: string;
  created_at: string;
}

export interface DataStore {
  getUserByToken(token: string): Promise<{ id: string; email?: string } | null>;
  getProfile(userId: string): Promise<Profile | null>;
  listFiles(ownerId: string): Promise<FileSummary[]>;
  getFileById(fileId: string): Promise<FileSummary | null>;
  getLatestVersion(fileId: string): Promise<StoredVersion | null>;
  listVersions(fileId: string): Promise<StoredVersion[]>;
  createFileWithVersion(params: {
    ownerId: string;
    name: string;
    storagePath: string;
    buffer: Buffer;
    contentType: string;
  }): Promise<{ file: FileSummary; version: StoredVersion }>;
  addVersion(params: {
    fileId: string;
    storagePath: string;
    buffer: Buffer;
    contentType: string;
  }): Promise<StoredVersion>;
  deleteFile(fileId: string, storagePaths: string[]): Promise<void>;
  downloadFile(storagePath: string): Promise<Buffer>;
  createTask(params: {
    fileId: string;
    userId: string;
    request: string;
  }): Promise<TaskRecord>;
  getTaskById(taskId: string): Promise<TaskRecord | null>;
  updateTask(
    taskId: string,
    patch: { status?: TaskStatus; operations?: unknown[]; error?: string | null }
  ): Promise<TaskRecord>;
  addTaskStep(params: {
    taskId: string;
    step: number;
    tool: string;
    input: unknown;
    result: unknown;
  }): Promise<void>;
  listTaskSteps(taskId: string): Promise<TaskStepRecord[]>;
  listWorkflows(ownerId: string): Promise<WorkflowRecord[]>;
  getWorkflowById(workflowId: string): Promise<WorkflowRecord | null>;
  createWorkflow(params: {
    ownerId: string;
    name: string;
    operations: unknown[];
  }): Promise<WorkflowRecord>;
  listProfiles(): Promise<Profile[]>;
  inviteUser(params: { email: string; name?: string; role: UserRole }): Promise<Profile>;
  signUpUser(params: { email: string; name?: string; password: string }): Promise<Profile>;
  deleteUser(userId: string): Promise<void>;
  listActivityLogs(limit?: number): Promise<AdminLogEntry[]>;
}

export function createSupabaseDataStore(env: AppEnv): DataStore {
  if (!env.supabaseUrl || !env.supabaseAnonKey || !env.supabaseServiceRoleKey) {
    throw new Error(
      "Missing Supabase env vars. Set SUPABASE_URL, SUPABASE_ANON_KEY, and SUPABASE_SERVICE_ROLE_KEY in .env."
    );
  }

  // Anon client strictly for verifying incoming user JWTs if needed
  const anonClient: SupabaseClient = createClient(env.supabaseUrl, env.supabaseAnonKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  // Service role client bypasses RLS: ALWAYS pair with explicit ownership checks in routes.
  const adminClient: SupabaseClient = createClient(
    env.supabaseUrl,
    env.supabaseServiceRoleKey,
    {
      auth: { persistSession: false, autoRefreshToken: false },
    }
  );

  const bucket = env.supabaseStorageBucket;

  // Keep the storage bucket aligned with every upload type the app accepts
  // (spreadsheets, documents, images, videos). Without this, a bucket
  // created with spreadsheet-only mime types rejects PDF/video uploads with
  // a storage 500 even though the API accepts them. Fire-and-forget: log and
  // continue if the bucket cannot be reconciled at startup.
  const ALLOWED_MIME_TYPES = [
    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    "text/csv",
    "application/csv",
    "application/pdf",
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    "text/plain",
    "text/markdown",
    "application/json",
    "image/png",
    "image/jpeg",
    "image/webp",
    "image/gif",
    "video/mp4",
    "video/quicktime",
    "video/webm",
  ];
  void (async () => {
    const existing = await adminClient.storage.getBucket(bucket);
    if (existing.error) {
      const created = await adminClient.storage.createBucket(bucket, {
        public: false,
        allowedMimeTypes: ALLOWED_MIME_TYPES,
        fileSizeLimit: 52428800,
      });
      if (created.error) {
        console.warn(`[storage] could not create bucket ${bucket}: ${created.error.message}`);
      }
      return;
    }
    const current = existing.data.allowed_mime_types ?? [];
    const missing = ALLOWED_MIME_TYPES.filter((t) => !current.includes(t));
    if (missing.length > 0 || (existing.data.file_size_limit ?? 0) < 52428800) {
      const { error } = await adminClient.storage.updateBucket(bucket, {
        public: false,
        allowedMimeTypes: ALLOWED_MIME_TYPES,
        fileSizeLimit: 52428800,
      });
      if (error) {
        console.warn(`[storage] could not reconcile bucket ${bucket}: ${error.message}`);
      } else {
        console.log(`[storage] bucket ${bucket} mime/size limits reconciled`);
      }
    }
  })().catch((err) => {
    console.warn("[storage] bucket reconciliation failed:", err instanceof Error ? err.message : err);
  });

  return {
    async getUserByToken(token: string) {
      const { data, error } = await anonClient.auth.getUser(token);
      if (error || !data.user) {
        return null;
      }
      return { id: data.user.id, email: data.user.email ?? undefined };
    },

    async getProfile(userId: string) {
      const { data, error } = await adminClient
        .from("profiles")
        .select("id, name, role")
        .eq("id", userId)
        .maybeSingle();

      if (error) {
        throw new HttpError(500, `Failed to load profile: ${error.message}`, "DB_ERROR");
      }
      if (!data) {
        return null;
      }
      return {
        id: data.id as string,
        name: (data.name as string | null) ?? null,
        role: data.role as "member" | "admin",
      };
    },

    async listFiles(ownerId: string) {
      const { data, error } = await adminClient
        .from("files")
        .select("id, owner_id, name, created_at, versions(number)")
        .eq("owner_id", ownerId)
        .order("created_at", { ascending: false });

      if (error) {
        throw new HttpError(500, `Failed to list files: ${error.message}`, "DB_ERROR");
      }

      return (data ?? []).map((row) => {
        const versions = (row.versions as Array<{ number: number }> | null) ?? [];
        const latestVersion =
          versions.length > 0
            ? Math.max(...versions.map((v) => v.number))
            : 1;
        return {
          id: row.id as string,
          owner_id: row.owner_id as string,
          name: row.name as string,
          created_at: row.created_at as string,
          latest_version: latestVersion,
        };
      });
    },

    async getFileById(fileId: string) {
      const { data, error } = await adminClient
        .from("files")
        .select("id, owner_id, name, created_at")
        .eq("id", fileId)
        .maybeSingle();

      if (error) {
        throw new HttpError(500, `Failed to load file: ${error.message}`, "DB_ERROR");
      }
      return (data as FileSummary | null) ?? null;
    },

    async getLatestVersion(fileId: string) {
      const { data, error } = await adminClient
        .from("versions")
        .select("id, file_id, number, storage_path, created_at")
        .eq("file_id", fileId)
        .order("number", { ascending: false })
        .limit(1)
        .maybeSingle();

      if (error) {
        throw new HttpError(500, `Failed to load file version: ${error.message}`, "DB_ERROR");
      }
      return (data as StoredVersion | null) ?? null;
    },

    async listVersions(fileId: string) {
      const { data, error } = await adminClient
        .from("versions")
        .select("id, file_id, number, storage_path, created_at")
        .eq("file_id", fileId)
        .order("number", { ascending: false });

      if (error) {
        throw new HttpError(500, `Failed to list versions: ${error.message}`, "DB_ERROR");
      }
      return (data as StoredVersion[]) ?? [];
    },

    async createFileWithVersion({ ownerId, name, storagePath, buffer, contentType }) {
      const { error: uploadError } = await adminClient.storage
        .from(bucket)
        .upload(storagePath, buffer, {
          contentType,
          upsert: false,
        });

      if (uploadError) {
        throw new HttpError(
          500,
          `Failed to upload file to storage: ${uploadError.message}`,
          "STORAGE_ERROR"
        );
      }

      const { data: fileData, error: fileError } = await adminClient
        .from("files")
        .insert({ owner_id: ownerId, name })
        .select("id, owner_id, name, created_at")
        .single();

      if (fileError || !fileData) {
        // Best-effort cleanup of uploaded blob
        await adminClient.storage.from(bucket).remove([storagePath]);
        throw new HttpError(
          500,
          `Failed to create file record: ${fileError?.message ?? "unknown"}`,
          "DB_ERROR"
        );
      }

      const { data: versionData, error: versionError } = await adminClient
        .from("versions")
        .insert({
          file_id: fileData.id,
          number: 1,
          storage_path: storagePath,
        })
        .select("id, file_id, number, storage_path, created_at")
        .single();

      if (versionError || !versionData) {
        await adminClient.from("files").delete().eq("id", fileData.id);
        await adminClient.storage.from(bucket).remove([storagePath]);
        throw new HttpError(
          500,
          `Failed to create initial version: ${versionError?.message ?? "unknown"}`,
          "DB_ERROR"
        );
      }

      return {
        file: {
          ...(fileData as FileSummary),
          latest_version: 1,
        },
        version: versionData as StoredVersion,
      };
    },

    async addVersion({ fileId, storagePath, buffer, contentType }) {
      const { error: uploadError } = await adminClient.storage
        .from(bucket)
        .upload(storagePath, buffer, {
          contentType,
          upsert: false,
        });

      if (uploadError) {
        throw new HttpError(
          500,
          `Failed to upload new version to storage: ${uploadError.message}`,
          "STORAGE_ERROR"
        );
      }

      const existing = await adminClient
        .from("versions")
        .select("number")
        .eq("file_id", fileId)
        .order("number", { ascending: false })
        .limit(1)
        .maybeSingle();

      if (existing.error) {
        await adminClient.storage.from(bucket).remove([storagePath]);
        throw new HttpError(
          500,
          `Failed to determine next version number: ${existing.error.message}`,
          "DB_ERROR"
        );
      }

      const nextNumber = ((existing.data?.number as number | undefined) ?? 0) + 1;
      const { data: versionData, error: versionError } = await adminClient
        .from("versions")
        .insert({
          file_id: fileId,
          number: nextNumber,
          storage_path: storagePath,
        })
        .select("id, file_id, number, storage_path, created_at")
        .single();

      if (versionError || !versionData) {
        await adminClient.storage.from(bucket).remove([storagePath]);
        throw new HttpError(
          500,
          `Failed to create version record: ${versionError?.message ?? "unknown"}`,
          "DB_ERROR"
        );
      }

      return versionData as StoredVersion;
    },

    async deleteFile(fileId: string, storagePaths: string[]) {
      if (storagePaths.length > 0) {
        const { error: removeError } = await adminClient.storage
          .from(bucket)
          .remove(storagePaths);
        if (removeError) {
          throw new HttpError(
            500,
            `Failed to remove stored file objects: ${removeError.message}`,
            "STORAGE_ERROR"
          );
        }
      }

      const { error } = await adminClient.from("files").delete().eq("id", fileId);
      if (error) {
        throw new HttpError(500, `Failed to delete file: ${error.message}`, "DB_ERROR");
      }
    },

    async downloadFile(storagePath: string) {
      const { data, error } = await adminClient.storage.from(bucket).download(storagePath);
      if (error || !data) {
        throw new HttpError(
          500,
          `Failed to read stored file: ${error?.message ?? "missing"}`,
          "STORAGE_ERROR"
        );
      }
      const arrayBuffer = await data.arrayBuffer();
      return Buffer.from(arrayBuffer);
    },

    async createTask({ fileId, userId, request }) {
      const { data, error } = await adminClient
        .from("tasks")
        .insert({
          file_id: fileId,
          user_id: userId,
          request,
          status: "running",
          operations: [],
        })
        .select("id, file_id, user_id, request, status, operations, error, created_at")
        .single();

      if (error || !data) {
        throw new HttpError(
          500,
          `Failed to create task: ${error?.message ?? "unknown"}`,
          "DB_ERROR"
        );
      }
      return data as TaskRecord;
    },

    async getTaskById(taskId: string) {
      const { data, error } = await adminClient
        .from("tasks")
        .select("id, file_id, user_id, request, status, operations, error, created_at")
        .eq("id", taskId)
        .maybeSingle();

      if (error) {
        throw new HttpError(500, `Failed to load task: ${error.message}`, "DB_ERROR");
      }
      return (data as TaskRecord | null) ?? null;
    },

    async updateTask(taskId, patch) {
      const { data, error } = await adminClient
        .from("tasks")
        .update(patch)
        .eq("id", taskId)
        .select("id, file_id, user_id, request, status, operations, error, created_at")
        .single();

      if (error || !data) {
        throw new HttpError(
          500,
          `Failed to update task: ${error?.message ?? "unknown"}`,
          "DB_ERROR"
        );
      }
      return data as TaskRecord;
    },

    async addTaskStep({ taskId, step, tool, input, result }) {
      const { error } = await adminClient.from("task_steps").insert({
        task_id: taskId,
        step,
        tool,
        input,
        result,
      });

      if (error) {
        throw new HttpError(500, `Failed to record task step: ${error.message}`, "DB_ERROR");
      }
    },

    async listTaskSteps(taskId: string) {
      const { data, error } = await adminClient
        .from("task_steps")
        .select("id, task_id, step, tool, input, result")
        .eq("task_id", taskId)
        .order("step", { ascending: true });

      if (error) {
        throw new HttpError(500, `Failed to list task steps: ${error.message}`, "DB_ERROR");
      }
      return (data as TaskStepRecord[]) ?? [];
    },

    async listWorkflows(ownerId: string) {
      const { data, error } = await adminClient
        .from("workflows")
        .select("id, owner_id, name, operations")
        .eq("owner_id", ownerId)
        .order("name", { ascending: true });

      if (error) {
        throw new HttpError(500, `Failed to list workflows: ${error.message}`, "DB_ERROR");
      }
      return (data as WorkflowRecord[]) ?? [];
    },

    async getWorkflowById(workflowId: string) {
      const { data, error } = await adminClient
        .from("workflows")
        .select("id, owner_id, name, operations")
        .eq("id", workflowId)
        .maybeSingle();

      if (error) {
        throw new HttpError(500, `Failed to load workflow: ${error.message}`, "DB_ERROR");
      }
      return (data as WorkflowRecord | null) ?? null;
    },

    async createWorkflow({ ownerId, name, operations }) {
      const { data, error } = await adminClient
        .from("workflows")
        .insert({
          owner_id: ownerId,
          name,
          operations,
        })
        .select("id, owner_id, name, operations")
        .single();

      if (error || !data) {
        throw new HttpError(
          500,
          `Failed to save workflow: ${error?.message ?? "unknown"}`,
          "DB_ERROR"
        );
      }
      return data as WorkflowRecord;
    },

    async listProfiles() {
      const { data, error } = await adminClient
        .from("profiles")
        .select("id, name, role")
        .order("role", { ascending: true });

      if (error) {
        throw new HttpError(500, `Failed to list users: ${error.message}`, "DB_ERROR");
      }
      return (data as Profile[]) ?? [];
    },

    async inviteUser({ email, name, role }) {
      const { data, error } = await adminClient.auth.admin.inviteUserByEmail(email, {
        data: { name: name ?? email.split("@")[0] },
      });

      if (error || !data.user) {
        throw new HttpError(
          400,
          `Failed to invite user: ${error?.message ?? "unknown"}`,
          "INVITE_ERROR"
        );
      }

      const displayName = name ?? email.split("@")[0];
      const { error: profileError } = await adminClient.from("profiles").upsert({
        id: data.user.id,
        name: displayName,
        role,
      });

      if (profileError) {
        throw new HttpError(
          500,
          `User invited, but failed to create profile row: ${profileError.message}`,
          "DB_ERROR"
        );
      }

      return {
        id: data.user.id,
        name: displayName,
        role,
        email: data.user.email ?? email,
      };
    },

    async signUpUser({ email, name, password }) {
      const displayName = name ?? email.split("@")[0];
      const { data, error } = await adminClient.auth.admin.createUser({
        email,
        password,
        email_confirm: true,
        user_metadata: { name: displayName },
      });

      if (error || !data.user) {
        const alreadyRegistered = /already.*registered|already been registered/i.test(
          error?.message ?? ""
        );
        throw new HttpError(
          alreadyRegistered ? 409 : 400,
          alreadyRegistered
            ? "An account with this email already exists. Try signing in."
            : `Could not create account: ${error?.message ?? "unknown"}`,
          alreadyRegistered ? "EMAIL_EXISTS" : "SIGNUP_FAILED"
        );
      }

      const { error: profileError } = await adminClient.from("profiles").upsert({
        id: data.user.id,
        name: displayName,
        role: "member",
      });

      if (profileError) {
        throw new HttpError(
          500,
          `Account created, but failed to create profile row: ${profileError.message}`,
          "DB_ERROR"
        );
      }

      return {
        id: data.user.id,
        name: displayName,
        role: "member" as const,
        email: data.user.email ?? email,
      };
    },

    async deleteUser(userId: string) {
      const { error } = await adminClient.auth.admin.deleteUser(userId);
      if (error) {
        throw new HttpError(500, `Failed to remove user: ${error.message}`, "DB_ERROR");
      }
    },

    async listActivityLogs(limit = 50) {
      const { data, error } = await adminClient
        .from("tasks")
        .select("id, file_id, user_id, request, status, operations, error, created_at")
        .order("created_at", { ascending: false })
        .limit(limit);

      if (error) {
        throw new HttpError(500, `Failed to load activity log: ${error.message}`, "DB_ERROR");
      }

      return (data ?? []).map((row) => ({
        id: row.id as string,
        file_id: row.file_id as string,
        user_id: row.user_id as string,
        request: row.request as string,
        status: row.status as string,
        operation_count: Array.isArray(row.operations) ? row.operations.length : 0,
        error: (row.error as string | null) ?? null,
        created_at: row.created_at as string,
      }));
    },
  };
}

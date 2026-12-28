import crypto from "node:crypto";
import type {
  AdminLogEntry,
  FileSummary,
  Profile,
  TaskRecord,
  TaskStepRecord,
  WorkflowRecord,
} from "@sheetagent/shared";
import { HttpError } from "../lib/errors";
import type { AppEnv, AiProvider } from "../lib/env";
import type { DataStore, StoredVersion } from "../lib/supabase";

export const ALICE_ID = "11111111-1111-4111-8111-111111111111";
export const BOB_ID = "22222222-2222-4222-8222-222222222222";
export const UNINVITED_ID = "33333333-3333-4333-8333-333333333333";

export function makeTestEnv(overrides: Partial<AppEnv> = {}): AppEnv {
  return {
    port: 4000,
    corsOrigin: "http://localhost:3000",
    supabaseUrl: "https://example.supabase.co",
    supabaseAnonKey: "anon-key",
    supabaseServiceRoleKey: "service-role-key",
    supabaseStorageBucket: "sheetagent-files",
    maxFileSizeBytes: 10 * 1024 * 1024,
    maxRows: 50_000,
    rateLimitPerMinute: 120,
    aiProvider: "gemini" as AiProvider,
    aiModel: "gemini-3.5-flash-lite",
    aiFallbacks: [],
    geminiApiKey: "",
    ollamaUrl: "http://localhost:11434",
    groqUrl: "https://api.groq.com/openai/v1",
    groqApiKey: "",
    openrouterUrl: "https://openrouter.ai/api/v1",
    openrouterApiKey: "",
    cloudflareUrl: "https://api.cloudflare.com/client/v4",
    cloudflareApiToken: "",
    cloudflareAccountId: "",
    nimUrl: "https://integrate.api.nvidia.com/v1",
    nimApiKey: "",
    hfUrl: "https://router.huggingface.co/v1",
    hfApiToken: "",
    museUrl: "",
    museApiKey: "",
    agentRunTimeoutMs: 90_000,
    redisUrl: "",
    workerConcurrency: 2,
    localRunnerAsync: false,
    workerMode: "",
    cloudRunJobName: "",
    gcpProjectId: "",
    ...overrides,
  };
}

export function makeMemoryStore() {
  const users = new Map<string, { id: string; email: string }>([
    ["token-alice", { id: ALICE_ID, email: "alice@example.test" }],
    ["token-bob", { id: BOB_ID, email: "bob@example.test" }],
    ["token-uninvited", { id: UNINVITED_ID, email: "stranger@example.test" }],
  ]);

  const profiles = new Map<string, Profile>([
    [ALICE_ID, { id: ALICE_ID, name: "Alice Dummy", role: "admin" }],
    [BOB_ID, { id: BOB_ID, name: "Bob Dummy", role: "member" }],
  ]);

  const files = new Map<string, FileSummary>();
  const versions = new Map<string, StoredVersion[]>();
  const blobs = new Map<string, Buffer>();
  const tasks = new Map<string, TaskRecord>();
  const steps = new Map<string, TaskStepRecord[]>();
  const workflows = new Map<string, WorkflowRecord>();
  let nextStepId = 1;

  const store: DataStore = {
    async getUserByToken(token) {
      return users.get(token) ?? null;
    },
    async getProfile(userId) {
      return profiles.get(userId) ?? null;
    },
    async listFiles(ownerId) {
      return Array.from(files.values())
        .filter((f) => f.owner_id === ownerId)
        .map((f) => {
          const vs = versions.get(f.id) ?? [];
          const latest = vs.length > 0 ? Math.max(...vs.map((v) => v.number)) : 1;
          return { ...f, latest_version: latest };
        });
    },
    async getFileById(fileId) {
      return files.get(fileId) ?? null;
    },
    async getLatestVersion(fileId) {
      const vs = versions.get(fileId) ?? [];
      if (vs.length === 0) return null;
      return [...vs].sort((a, b) => b.number - a.number)[0];
    },
    async listVersions(fileId) {
      return [...(versions.get(fileId) ?? [])].sort((a, b) => b.number - a.number);
    },
    async createFileWithVersion({ ownerId, name, storagePath, buffer }) {
      const now = new Date().toISOString();
      const file: FileSummary = {
        id: crypto.randomUUID(),
        owner_id: ownerId,
        name,
        created_at: now,
        latest_version: 1,
      };
      const version: StoredVersion = {
        id: crypto.randomUUID(),
        file_id: file.id,
        number: 1,
        storage_path: storagePath,
        created_at: now,
      };
      files.set(file.id, file);
      versions.set(file.id, [version]);
      blobs.set(storagePath, buffer);
      return { file, version };
    },
    async addVersion({ fileId, storagePath, buffer }) {
      const existing = versions.get(fileId) ?? [];
      const maxNum = existing.reduce((acc, v) => Math.max(acc, v.number), 0);
      const version: StoredVersion = {
        id: crypto.randomUUID(),
        file_id: fileId,
        number: maxNum + 1,
        storage_path: storagePath,
        created_at: new Date().toISOString(),
      };
      versions.set(fileId, [...existing, version]);
      blobs.set(storagePath, buffer);
      return version;
    },
    async deleteFile(fileId, storagePaths) {
      files.delete(fileId);
      versions.delete(fileId);
      for (const p of storagePaths) blobs.delete(p);
    },
    async downloadFile(storagePath) {
      const buf = blobs.get(storagePath);
      if (!buf) throw new Error(`Missing blob: ${storagePath}`);
      return buf;
    },
    async createTask({ fileId, userId, request }) {
      const task: TaskRecord = {
        id: crypto.randomUUID(),
        file_id: fileId,
        user_id: userId,
        request,
        status: "running",
        operations: [],
        error: null,
        created_at: new Date().toISOString(),
      };
      tasks.set(task.id, task);
      steps.set(task.id, []);
      return task;
    },
    async getTaskById(taskId) {
      return tasks.get(taskId) ?? null;
    },
    async updateTask(taskId, patch) {
      const existing = tasks.get(taskId);
      if (!existing) throw new Error(`Missing task: ${taskId}`);
      const updated: TaskRecord = {
        ...existing,
        ...(patch.status !== undefined ? { status: patch.status } : {}),
        ...(patch.operations !== undefined ? { operations: patch.operations } : {}),
        ...(patch.error !== undefined ? { error: patch.error } : {}),
      };
      tasks.set(taskId, updated);
      return updated;
    },
    async addTaskStep({ taskId, step, tool, input, result }) {
      const list = steps.get(taskId) ?? [];
      list.push({
        id: nextStepId++,
        task_id: taskId,
        step,
        tool,
        input,
        result,
      });
      steps.set(taskId, list);
    },
    async listTaskSteps(taskId) {
      return [...(steps.get(taskId) ?? [])];
    },
    async listWorkflows(ownerId) {
      return Array.from(workflows.values()).filter((w) => w.owner_id === ownerId);
    },
    async getWorkflowById(workflowId) {
      return workflows.get(workflowId) ?? null;
    },
    async createWorkflow({ ownerId, name, operations }) {
      const wf: WorkflowRecord = {
        id: crypto.randomUUID(),
        owner_id: ownerId,
        name,
        operations,
      };
      workflows.set(wf.id, wf);
      return wf;
    },
    async listProfiles() {
      return Array.from(profiles.values());
    },
    async inviteUser({ email, name, role }) {
      const id = crypto.randomUUID();
      const profile: Profile = {
        id,
        name: name ?? email.split("@")[0],
        role,
        email,
      };
      profiles.set(id, profile);
      users.set(`token-${id}`, { id, email });
      return profile;
    },
    async signUpUser({ email, name, password }) {
      void password;
      if (Array.from(profiles.values()).some((p) => p.email === email)) {
        throw new HttpError(409, "An account with this email already exists. Try signing in.", "EMAIL_EXISTS");
      }
      const id = crypto.randomUUID();
      const profile: Profile = {
        id,
        name: name ?? email.split("@")[0],
        role: "member",
        email,
      };
      profiles.set(id, profile);
      users.set(`token-${id}`, { id, email });
      return profile;
    },
    async deleteUser(userId) {
      profiles.delete(userId);
    },
    async listActivityLogs(limit = 50): Promise<AdminLogEntry[]> {
      return Array.from(tasks.values())
        .slice(-limit)
        .reverse()
        .map((t) => ({
          id: t.id,
          file_id: t.file_id,
          user_id: t.user_id,
          request: t.request,
          status: t.status,
          operation_count: t.operations.length,
          error: t.error,
          created_at: t.created_at,
        }));
    },
  };

  return { store, files, versions, blobs, tasks, steps, profiles, users, workflows };
}
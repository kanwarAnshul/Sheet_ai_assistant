import type {
  AdminLogEntry,
  ApiErrorBody,
  CreateBlankFileInput,
  ExportFormat,
  FileSummary,
  PreviewResponse,
  Profile,
  SheetMeta,
  TaskDiffResponse,
  TaskRecord,
  TaskStepRecord,
  UserRole,
  VersionSummary,
  WorkflowRecord,
} from "@sheetagent/shared";
import { getSupabaseBrowserClient } from "./supabase";

const API_BASE = process.env.NEXT_PUBLIC_API_URL || "http://localhost:4000";

export class ApiError extends Error {
  public readonly status: number;
  public readonly code?: string;

  constructor(status: number, message: string, code?: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

async function getAccessToken(): Promise<string> {
  const supabase = getSupabaseBrowserClient();
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  if (!token) {
    throw new ApiError(401, "Please sign in to continue.", "UNAUTHORIZED");
  }
  return token;
}

async function requestJson<T>(path: string, init: RequestInit = {}): Promise<T> {
  const token = await getAccessToken();
  const headers = new Headers(init.headers);
  headers.set("Authorization", `Bearer ${token}`);

  if (init.body && !(init.body instanceof FormData) && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }

  const res = await fetch(`${API_BASE}${path}`, {
    ...init,
    headers,
  });

  const payload = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = payload as Partial<ApiErrorBody>;
    throw new ApiError(
      res.status,
      err.error || `Request failed with status ${res.status}`,
      err.code
    );
  }
  return payload as T;
}

export async function fetchCurrentUser(): Promise<{ user: Profile }> {
  return requestJson("/me");
}

/** Public sign-up (no session yet). Creates a member account on the API. */
export async function signUp(input: {
  name?: string;
  email: string;
  password: string;
}): Promise<{ user: Profile }> {
  const res = await fetch(`${API_BASE}/auth/signup`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(input),
  });
  const payload = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = payload as Partial<ApiErrorBody>;
    // Surface the first field message for validation errors when available
    const details = (payload as { details?: { fieldErrors?: Record<string, string[]> } }).details;
    const fieldMessage = details?.fieldErrors
      ? Object.values(details.fieldErrors).flat()[0]
      : undefined;
    throw new ApiError(
      res.status,
      fieldMessage || err.error || `Request failed with status ${res.status}`,
      err.code
    );
  }
  return payload as { user: Profile };
}

export async function listFiles(): Promise<{ files: FileSummary[] }> {
  return requestJson("/files");
}

export async function uploadSpreadsheet(file: File): Promise<{
  file: FileSummary;
  version: number;
  sheets: SheetMeta[];
  warnings: string[];
}> {
  const formData = new FormData();
  formData.append("file", file);
  return requestJson("/files", {
    method: "POST",
    body: formData,
  });
}

export async function importGoogleSheet(input: {
  googleSheetUrl: string;
  name?: string;
}): Promise<{
  file: FileSummary;
  version: number;
  sheets: SheetMeta[];
  warnings: string[];
  source: "google_sheet";
}> {
  return requestJson("/files", {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export async function createBlankSpreadsheet(input: CreateBlankFileInput): Promise<{
  file: FileSummary;
  version: number;
  sheets: SheetMeta[];
  warnings: string[];
}> {
  return requestJson("/files", {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export async function deleteFileById(fileId: string): Promise<{ deleted: boolean; id: string }> {
  return requestJson(`/files/${encodeURIComponent(fileId)}`, {
    method: "DELETE",
  });
}

export async function fetchPreview(params: {
  fileId: string;
  sheet?: string;
  page?: number;
  pageSize?: number;
}): Promise<PreviewResponse> {
  const search = new URLSearchParams();
  if (params.sheet) search.set("sheet", params.sheet);
  if (params.page) search.set("page", String(params.page));
  if (params.pageSize) search.set("pageSize", String(params.pageSize));
  const query = search.toString();
  return requestJson(`/files/${encodeURIComponent(params.fileId)}/preview${query ? `?${query}` : ""}`);
}

export async function listVersions(fileId: string): Promise<{
  file: FileSummary;
  versions: VersionSummary[];
}> {
  return requestJson(`/files/${encodeURIComponent(fileId)}/versions`);
}

export async function restoreVersion(
  fileId: string,
  versionNumber: number
): Promise<{ restoredFrom: number; version: VersionSummary }> {
  return requestJson(`/files/${encodeURIComponent(fileId)}/restore`, {
    method: "POST",
    body: JSON.stringify({ versionNumber }),
  });
}

export async function downloadExport(params: {
  fileId: string;
  format: ExportFormat;
  sheet?: string;
}): Promise<void> {
  const token = await getAccessToken();
  const search = new URLSearchParams({ format: params.format });
  if (params.sheet) search.set("sheet", params.sheet);

  const res = await fetch(
    `${API_BASE}/files/${encodeURIComponent(params.fileId)}/export?${search.toString()}`,
    {
      headers: { Authorization: `Bearer ${token}` },
    }
  );

  if (!res.ok) {
    const payload = await res.json().catch(() => ({}));
    const err = payload as Partial<ApiErrorBody>;
    throw new ApiError(
      res.status,
      err.error || `Export failed with status ${res.status}`,
      err.code
    );
  }

  const blob = await res.blob();
  const disposition = res.headers.get("Content-Disposition") ?? "";
  const filenameMatch = /filename="([^"]+)"/i.exec(disposition);
  const filename = filenameMatch?.[1] ?? `export.${params.format}`;

  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

/** Download the stored original file (any supported upload type). */
export async function downloadOriginal(fileId: string, fallbackName = "file"): Promise<void> {
  const token = await getAccessToken();
  const res = await fetch(`${API_BASE}/files/${encodeURIComponent(fileId)}/download`, {
    headers: { Authorization: `Bearer ${token}` },
  });

  if (!res.ok) {
    const payload = await res.json().catch(() => ({}));
    const err = payload as Partial<ApiErrorBody>;
    throw new ApiError(
      res.status,
      err.error || `Download failed with status ${res.status}`,
      err.code
    );
  }

  const blob = await res.blob();
  const disposition = res.headers.get("Content-Disposition") ?? "";
  const filenameMatch = /filename="([^"]+)"/i.exec(disposition);
  const filename = filenameMatch?.[1] ?? fallbackName;

  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

export interface TaskApiResponse {
  task: TaskRecord;
  steps: TaskStepRecord[];
  summary: string | null;
  pendingQuestion: { question: string; choices?: string[] } | null;
  operationResults: Array<{
    op: string;
    sheet: string;
    rowsAdded: number;
    rowsRemoved: number;
    rowsChanged: number;
    cellsChanged: number;
    message: string;
    warnings: string[];
  }>;
}

export async function startTask(
  fileId: string,
  requestText: string,
  attachmentFileIds?: string[]
): Promise<TaskApiResponse> {
  return requestJson(`/files/${encodeURIComponent(fileId)}/tasks`, {
    method: "POST",
    body: JSON.stringify({ request: requestText, attachmentFileIds }),
  });
}

/** Upload prompt attachments (any supported type) and return their file IDs. */
export async function uploadAttachments(files: File[]): Promise<string[]> {
  const ids: string[] = [];
  for (const f of files) {
    const uploaded = await uploadSpreadsheet(f);
    ids.push(uploaded.file.id);
  }
  return ids;
}

export async function fetchTask(taskId: string): Promise<TaskApiResponse> {
  return requestJson(`/tasks/${encodeURIComponent(taskId)}`);
}

export async function replyTask(
  taskId: string,
  answer: string
): Promise<TaskApiResponse> {
  return requestJson(`/tasks/${encodeURIComponent(taskId)}/reply`, {
    method: "POST",
    body: JSON.stringify({ answer }),
  });
}

export async function stopTask(taskId: string): Promise<{ task: TaskRecord }> {
  return requestJson(`/tasks/${encodeURIComponent(taskId)}/stop`, {
    method: "POST",
  });
}

export async function applyTask(
  taskId: string
): Promise<{ task: TaskRecord; version: VersionSummary }> {
  return requestJson(`/tasks/${encodeURIComponent(taskId)}/apply`, {
    method: "POST",
  });
}

export async function rejectTask(taskId: string): Promise<{ task: TaskRecord }> {
  return requestJson(`/tasks/${encodeURIComponent(taskId)}/reject`, {
    method: "POST",
  });
}

export async function fetchTaskDiff(taskId: string): Promise<TaskDiffResponse> {
  return requestJson(`/tasks/${encodeURIComponent(taskId)}/diff`);
}

export async function listWorkflows(): Promise<{ workflows: WorkflowRecord[] }> {
  return requestJson("/workflows");
}

export async function saveWorkflow(
  name: string,
  operations: unknown[]
): Promise<{ workflow: WorkflowRecord }> {
  return requestJson("/workflows", {
    method: "POST",
    body: JSON.stringify({ name, operations }),
  });
}

export async function runWorkflow(
  workflowId: string,
  fileId: string
): Promise<{ task: TaskRecord; summary: string; issues: string[] }> {
  return requestJson(`/workflows/${encodeURIComponent(workflowId)}/run`, {
    method: "POST",
    body: JSON.stringify({ fileId }),
  });
}

export async function listAdminUsers(): Promise<{
  users: Profile[];
  limits: { maxFileSizeMb: number; maxRows: number; rateLimitPerMinute: number };
}> {
  return requestJson("/admin/users");
}

export async function inviteAdminUser(input: {
  email: string;
  name?: string;
  role: UserRole;
}): Promise<{ user: Profile }> {
  return requestJson("/admin/invites", {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export async function removeAdminUser(userId: string): Promise<{ deleted: boolean; id: string }> {
  return requestJson(`/admin/users/${encodeURIComponent(userId)}`, {
    method: "DELETE",
  });
}

export async function listAdminLogs(): Promise<{ logs: AdminLogEntry[] }> {
  return requestJson("/admin/logs");
}

import { z } from "zod";
import { sheetOperationSchema } from "./operations";
import { cellValueSchema, userRoleSchema } from "./schemas";

export const createWorkflowSchema = z.object({
  name: z
    .string()
    .trim()
    .min(1, "Workflow name is required")
    .max(120, "Workflow name must be 120 characters or fewer"),
  operations: z
    .array(sheetOperationSchema)
    .min(1, "A workflow must contain at least one operation"),
});

export const runWorkflowSchema = z.object({
  fileId: z.string().uuid("Invalid file ID"),
});

export const workflowIdParamSchema = z.object({
  id: z.string().uuid("Invalid workflow ID"),
});

export const inviteUserSchema = z.object({
  email: z.string().trim().email("Enter a valid email address"),
  name: z.string().trim().min(1).max(120).optional(),
  role: userRoleSchema.default("member"),
});

export const userIdParamSchema = z.object({
  id: z.string().uuid("Invalid user ID"),
});

export interface WorkflowRecord {
  id: string;
  owner_id: string;
  name: string;
  operations: unknown[];
}

export interface SheetDiffSection {
  sheet: string;
  beforeColumns: string[];
  afterColumns: string[];
  beforeRowCount: number;
  afterRowCount: number;
  beforeSample: Array<Array<z.infer<typeof cellValueSchema>>>;
  afterSample: Array<Array<z.infer<typeof cellValueSchema>>>;
  status: "unchanged" | "modified" | "added" | "removed";
}

export interface TaskDiffResponse {
  taskId: string;
  fileId: string;
  status: string;
  summary: string | null;
  operationCount: number;
  totalRowsAdded: number;
  totalRowsRemoved: number;
  totalCellsChanged: number;
  sheets: SheetDiffSection[];
}

export interface AdminLogEntry {
  id: string;
  file_id: string;
  user_id: string;
  request: string;
  status: string;
  operation_count: number;
  error: string | null;
  created_at: string;
}

export type CreateWorkflowInput = z.infer<typeof createWorkflowSchema>;
export type RunWorkflowInput = z.infer<typeof runWorkflowSchema>;
export type InviteUserInput = z.infer<typeof inviteUserSchema>;

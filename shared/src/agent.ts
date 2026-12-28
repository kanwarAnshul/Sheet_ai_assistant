import { z } from "zod";
import { sheetOperationSchema } from "./operations";

export const taskStatusSchema = z.enum([
  "running",
  "waiting",
  "review",
  "applied",
  "rejected",
  "failed",
]);

export const agentToolNameSchema = z.enum([
  "inspect_sheet",
  "sample_values",
  "run_operation",
  "validate",
  "ask_user",
  "finish",
]);

export const inspectSheetInputSchema = z.object({
  sheet: z.string().min(1),
});

export const sampleValuesInputSchema = z.object({
  sheet: z.string().min(1),
  column: z.string().min(1),
});

export const runOperationInputSchema = z.object({
  operation: sheetOperationSchema,
});

export const validateInputSchema = z.object({
  checks: z.array(z.string()).default(["row_counts", "totals", "formula_errors"]),
});

export const askUserInputSchema = z.object({
  question: z.string().min(1).max(1000),
  choices: z.array(z.string().min(1).max(200)).max(8).optional(),
});

export const finishInputSchema = z.object({
  summary: z.string().min(1).max(2000),
});

export const startTaskBodySchema = z.object({
  request: z
    .string()
    .trim()
    .min(1, "Please enter a request for the agent.")
    .max(2000, "Request must be 2000 characters or fewer."),
  /** Files already uploaded by the user (prompt attachments: spreadsheets,
   *  documents, images, videos). Their parsed content is appended to the
   *  agent's context; the stored task request stays the user's own text. */
  attachmentFileIds: z.array(z.string().uuid()).max(10).optional(),
});

export const replyTaskBodySchema = z.object({
  answer: z
    .string()
    .trim()
    .min(1, "Please provide an answer.")
    .max(1000, "Answer must be 1000 characters or fewer."),
});

export const taskIdParamSchema = z.object({
  id: z.string().uuid("Invalid task ID"),
});

export type TaskStatus = z.infer<typeof taskStatusSchema>;
export type AgentToolName = z.infer<typeof agentToolNameSchema>;
export type StartTaskInput = z.infer<typeof startTaskBodySchema>;
export type ReplyTaskInput = z.infer<typeof replyTaskBodySchema>;

export interface TaskRecord {
  id: string;
  file_id: string;
  user_id: string;
  request: string;
  status: TaskStatus;
  operations: unknown[];
  error: string | null;
  created_at: string;
}

export interface TaskStepRecord {
  id?: number;
  task_id: string;
  step: number;
  tool: string;
  input: unknown;
  result: unknown;
}

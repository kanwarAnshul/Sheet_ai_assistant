import crypto from "node:crypto";
import path from "node:path";
import { Router } from "express";
import type { SheetDiffSection, TaskDiffResponse } from "@sheetagent/shared";
import {
  fileIdParamSchema,
  replyTaskBodySchema,
  startTaskBodySchema,
  taskIdParamSchema,
} from "@sheetagent/shared";
import { createInitialAgentState, type AgentLoopState } from "../agent/loop";
import type { TaskEvent, TaskRunner } from "../agent/task-runner";
import { exportWorkbookToXlsx } from "../engine/export";
import { parseSpreadsheetBuffer } from "../engine/import";
import { applyOperation } from "../engine/operations";
import { assertFileOwnership, type AuthenticatedRequest } from "../lib/auth";
import type { AppEnv } from "../lib/env";
import { HttpError } from "../lib/errors";
import type { DataStore } from "../lib/supabase";

async function assertTaskOwnership(store: DataStore, taskId: string, userId: string) {
  const task = await store.getTaskById(taskId);
  if (!task) {
    throw new HttpError(404, "Task not found.", "NOT_FOUND");
  }
  if (task.user_id !== userId) {
    throw new HttpError(403, "You do not have access to this task.", "FORBIDDEN");
  }
  return task;
}

function serializeTaskResponse(
  task: Awaited<ReturnType<DataStore["getTaskById"]>> & object,
  steps: unknown[],
  state?: AgentLoopState
) {
  return {
    task: {
      ...task,
      status: state?.status ?? task.status,
      operations: state?.operations ?? task.operations,
      error: state?.error ?? task.error,
    },
    steps,
    summary: state?.summary ?? null,
    pendingQuestion: state?.pendingQuestion ?? null,
    operationResults: state?.operationResults ?? [],
  };
}

const TERMINAL_STATUSES = ["review", "applied", "rejected", "failed"];

const ATTACHMENT_MAX_CHARS_PER_FILE = 12000;
const ATTACHMENT_MAX_TOTAL_CHARS = 60000;

/**
 * Build the agent-context section for prompt attachments (files the user
 * uploaded and attached to their prompt). Each attachment is ownership-
 * checked, parsed with the same pipeline as uploads, and summarized as
 * text the agent can act on. Failures to read one attachment degrade to a
 * note instead of failing the whole task.
 */
export async function buildAttachmentPromptSection(params: {
  store: DataStore;
  env: AppEnv;
  userId: string;
  attachmentFileIds: string[];
  excludeFileId?: string;
}): Promise<string> {
  const { store, env, userId, excludeFileId } = params;
  const ids = [...new Set(params.attachmentFileIds)].filter((id) => id !== excludeFileId);
  if (ids.length === 0) return "";

  const sections: string[] = [];
  let totalChars = 0;

  for (const attachmentId of ids) {
    const attFile = await assertFileOwnership(store, attachmentId, userId);
    const version = await store.getLatestVersion(attFile.id);
    const header = `\n\n--- Attached file: ${attFile.name} ---`;
    if (!version) {
      sections.push(`${header}\n(no stored content found)`);
      continue;
    }
    try {
      const buffer = await store.downloadFile(version.storage_path);
      const storageExt = path.extname(version.storage_path) || path.extname(attFile.name);
      const filenameForParse = attFile.name.toLowerCase().endsWith(storageExt.toLowerCase())
        ? attFile.name
        : `${attFile.name}${storageExt}`;
      const parsed = await parseSpreadsheetBuffer({
        buffer,
        filename: filenameForParse,
        maxRows: env.maxRows,
        maxFileSizeBytes: env.maxFileSizeBytes,
      });

      const lines: string[] = [header];
      for (const sheet of parsed.sheets) {
        if (parsed.format === "document") {
          lines.push(...sheet.rows.slice(0, 80).map((r) => String(r[0] ?? "")));
        } else {
          lines.push(
            `Sheet "${sheet.name}" (${sheet.rows.length} rows; columns: ${sheet.columns.join(", ")}):`
          );
          for (const row of sheet.rows.slice(0, 30)) {
            lines.push(row.map((c) => (c === null ? "" : String(c))).join(" | "));
          }
          if (sheet.rows.length > 30) lines.push(`… (${sheet.rows.length - 30} more rows)`);
        }
      }
      let section = lines.join("\n");
      if (section.length > ATTACHMENT_MAX_CHARS_PER_FILE) {
        section = section.slice(0, ATTACHMENT_MAX_CHARS_PER_FILE) + "\n[attachment truncated]";
      }
      sections.push(section);
      totalChars += section.length;
      if (totalChars >= ATTACHMENT_MAX_TOTAL_CHARS) break;
    } catch (err) {
      sections.push(
        `${header}\n(could not be read: ${err instanceof Error ? err.message : "unknown error"})`
      );
    }
  }

  const joined = sections.join("");
  return joined.length > ATTACHMENT_MAX_TOTAL_CHARS
    ? joined.slice(0, ATTACHMENT_MAX_TOTAL_CHARS) + "\n[attachments truncated]"
    : joined;
}

export function createFileTasksRouter(deps: {
  store: DataStore;
  env: AppEnv;
  runner: TaskRunner;
}) {
  const { store, env, runner } = deps;
  const router = Router({ mergeParams: true });

  // POST /files/:id/tasks - start a new agent run on a temporary copy of the latest version
  router.post("/:id/tasks", async (req: AuthenticatedRequest, res, next) => {
    try {
      const idResult = fileIdParamSchema.safeParse(req.params);
      if (!idResult.success) {
        throw new HttpError(400, "Invalid file ID.", "VALIDATION_ERROR");
      }

      const bodyResult = startTaskBodySchema.safeParse(req.body);
      if (!bodyResult.success) {
        throw new HttpError(
          400,
          "Invalid task request.",
          "VALIDATION_ERROR",
          bodyResult.error.flatten()
        );
      }

      const file = await assertFileOwnership(store, idResult.data.id, req.user!.id);
      const latestVersion = await store.getLatestVersion(file.id);
      if (!latestVersion) {
        throw new HttpError(404, "No version found for this file.", "NOT_FOUND");
      }

      const buffer = await store.downloadFile(latestVersion.storage_path);
      const storageExt =
        path.extname(latestVersion.storage_path) || path.extname(file.name);
      const filenameForParse = file.name.toLowerCase().endsWith(storageExt.toLowerCase())
        ? file.name
        : `${file.name}${storageExt}`;

      const workbook = await parseSpreadsheetBuffer({
        buffer,
        filename: filenameForParse,
        maxRows: env.maxRows,
        maxFileSizeBytes: env.maxFileSizeBytes,
      });

      const attachmentSection = bodyResult.data.attachmentFileIds?.length
        ? await buildAttachmentPromptSection({
            store,
            env,
            userId: req.user!.id,
            attachmentFileIds: bodyResult.data.attachmentFileIds,
            excludeFileId: file.id,
          })
        : "";

      const task = await store.createTask({
        fileId: file.id,
        userId: req.user!.id,
        request: bodyResult.data.request,
      });

      const state = createInitialAgentState({
        taskId: task.id,
        fileId: file.id,
        userId: req.user!.id,
        // Agent sees the user's prompt PLUS attachment context; the stored
        // task request stays exactly what the user typed.
        request: bodyResult.data.request + attachmentSection,
        workbook,
      });

      // Local runner: resolves when the run finishes (201 with final state).
      // Redis runner: resolves once queued (202, worker executes async; the
      // client follows progress via GET /tasks/:id or the SSE stream).
      await runner.enqueue(state);

      const refreshed = (await store.getTaskById(task.id)) ?? task;
      const steps = await store.listTaskSteps(task.id);
      const snapshot = await runner.getState(task.id);
      const statusCode = refreshed.status === "running" ? 202 : 201;
      res.status(statusCode).json(serializeTaskResponse(refreshed, steps, snapshot));
    } catch (err) {
      next(err);
    }
  });

  return router;
}

export function createTasksRouter(deps: {
  store: DataStore;
  env: AppEnv;
  runner: TaskRunner;
}) {
  const { store, env, runner } = deps;
  const router = Router();

  // GET /tasks/:id - inspect task status, steps, summary, and any pending question
  router.get("/:id", async (req: AuthenticatedRequest, res, next) => {
    try {
      const idResult = taskIdParamSchema.safeParse(req.params);
      if (!idResult.success) {
        throw new HttpError(400, "Invalid task ID.", "VALIDATION_ERROR");
      }

      const task = await assertTaskOwnership(store, idResult.data.id, req.user!.id);
      const steps = await store.listTaskSteps(task.id);
      const snapshot = await runner.getState(task.id);
      res.json(serializeTaskResponse(task, steps, snapshot));
    } catch (err) {
      next(err);
    }
  });

  // GET /tasks/:id/events - Server-Sent Events stream of agent steps and status updates
  router.get("/:id/events", async (req: AuthenticatedRequest, res, next) => {
    try {
      const idResult = taskIdParamSchema.safeParse(req.params);
      if (!idResult.success) {
        throw new HttpError(400, "Invalid task ID.", "VALIDATION_ERROR");
      }

      const task = await assertTaskOwnership(store, idResult.data.id, req.user!.id);

      res.setHeader("Content-Type", "text/event-stream");
      res.setHeader("Cache-Control", "no-cache");
      res.setHeader("Connection", "keep-alive");
      res.flushHeaders?.();

      const send = (eventName: string, payload: unknown) => {
        res.write(`event: ${eventName}\ndata: ${JSON.stringify(payload)}\n\n`);
      };

      // Subscribe first (buffering) so no step is missed between replaying
      // persisted history and attaching to the live stream.
      let live = false;
      let cleanedUp = false;
      const buffered: TaskEvent[] = [];
      let unsubscribe: (() => Promise<void> | void) | undefined;
      const cleanup = () => {
        if (cleanedUp) return;
        cleanedUp = true;
        clearInterval(heartbeat);
        void unsubscribe?.();
      };
      const finishIfTerminal = (status: unknown) => {
        if (typeof status === "string" && TERMINAL_STATUSES.includes(status)) {
          cleanup();
          res.end();
          return true;
        }
        return false;
      };

      unsubscribe = await runner.subscribe(task.id, (evt) => {
        if (!live) {
          buffered.push(evt);
          return;
        }
        send(evt.type, evt);
        if (evt.type === "status") finishIfTerminal(evt.status);
      });

      // Heartbeat keeps proxies/LBs from idling the connection closed.
      const heartbeat = setInterval(() => {
        if (!cleanedUp) res.write(": ping\n\n");
      }, 15_000);
      req.on("close", cleanup);

      // Replay persisted steps immediately so late subscribers see full history
      const steps = await store.listTaskSteps(task.id);
      for (const step of steps) {
        send("step", step);
      }

      const freshTask = (await store.getTaskById(task.id)) ?? task;
      const snapshot = await runner.getState(task.id);
      const currentStatus = snapshot?.status ?? freshTask.status;
      send("status", {
        status: currentStatus,
        summary: snapshot?.summary ?? null,
        pendingQuestion: snapshot?.pendingQuestion ?? null,
        error: snapshot?.error ?? freshTask.error,
      });

      live = true;
      const replayedSteps = new Set(steps.map((s) => (s as { step?: number }).step));
      for (const evt of buffered) {
        if (evt.type === "step") {
          const stepNo = (evt.step as { step?: number } | undefined)?.step;
          if (stepNo !== undefined && replayedSteps.has(stepNo)) continue;
        }
        send(evt.type, evt);
      }
      buffered.length = 0;

      if (finishIfTerminal(currentStatus)) return;
      // A live task with no snapshot anymore (e.g. local runner finished and
      // the client connected after completion) also ends the stream.
      if (!snapshot && TERMINAL_STATUSES.includes(freshTask.status)) {
        cleanup();
        res.end();
      }
    } catch (err) {
      next(err);
    }
  });

  // GET /tasks/:id/diff - before/after comparison and change counts for Review screen
  router.get("/:id/diff", async (req: AuthenticatedRequest, res, next) => {
    try {
      const idResult = taskIdParamSchema.safeParse(req.params);
      if (!idResult.success) {
        throw new HttpError(400, "Invalid task ID.", "VALIDATION_ERROR");
      }

      const task = await assertTaskOwnership(store, idResult.data.id, req.user!.id);
      const snapshot = await runner.getState(task.id);

      let beforeWb = snapshot?.originalWorkbook;
      let afterWb = snapshot?.workingWorkbook;
      let totalRowsAdded = 0;
      let totalRowsRemoved = 0;
      let totalCellsChanged = 0;

      if (!beforeWb || !afterWb) {
        const file = await assertFileOwnership(store, task.file_id, req.user!.id);
        const latestVersion = await store.getLatestVersion(file.id);
        if (!latestVersion) {
          throw new HttpError(404, "No version found for this file.", "NOT_FOUND");
        }
        const buffer = await store.downloadFile(latestVersion.storage_path);
        const storageExt =
          path.extname(latestVersion.storage_path) || path.extname(file.name);
        const filenameForParse = file.name.toLowerCase().endsWith(storageExt.toLowerCase())
          ? file.name
          : `${file.name}${storageExt}`;
        beforeWb = await parseSpreadsheetBuffer({
          buffer,
          filename: filenameForParse,
          maxRows: env.maxRows,
          maxFileSizeBytes: env.maxFileSizeBytes,
        });
        let replayed = beforeWb;
        for (const op of task.operations) {
          const out = applyOperation(replayed, op);
          replayed = out.workbook;
          totalRowsAdded += out.result.rowsAdded;
          totalRowsRemoved += out.result.rowsRemoved;
          totalCellsChanged += out.result.cellsChanged;
        }
        afterWb = replayed;
      } else {
        for (const r of snapshot?.operationResults ?? []) {
          totalRowsAdded += r.rowsAdded;
          totalRowsRemoved += r.rowsRemoved;
          totalCellsChanged += r.cellsChanged;
        }
      }

      const sheetNames = Array.from(
        new Set([
          ...beforeWb.sheets.map((s) => s.name),
          ...afterWb.sheets.map((s) => s.name),
        ])
      );

      const sheets: SheetDiffSection[] = sheetNames.map((name) => {
        const before = beforeWb!.sheets.find((s) => s.name === name);
        const after = afterWb!.sheets.find((s) => s.name === name);
        if (!before && after) {
          return {
            sheet: name,
            beforeColumns: [],
            afterColumns: after.columns,
            beforeRowCount: 0,
            afterRowCount: after.rows.length,
            beforeSample: [],
            afterSample: after.rows.slice(0, 20),
            status: "added",
          };
        }
        if (before && !after) {
          return {
            sheet: name,
            beforeColumns: before.columns,
            afterColumns: [],
            beforeRowCount: before.rows.length,
            afterRowCount: 0,
            beforeSample: before.rows.slice(0, 20),
            afterSample: [],
            status: "removed",
          };
        }
        const changed =
          JSON.stringify(before!.columns) !== JSON.stringify(after!.columns) ||
          before!.rows.length !== after!.rows.length ||
          JSON.stringify(before!.rows.slice(0, 100)) !==
            JSON.stringify(after!.rows.slice(0, 100));

        return {
          sheet: name,
          beforeColumns: before!.columns,
          afterColumns: after!.columns,
          beforeRowCount: before!.rows.length,
          afterRowCount: after!.rows.length,
          beforeSample: before!.rows.slice(0, 20),
          afterSample: after!.rows.slice(0, 20),
          status: changed ? "modified" : "unchanged",
        };
      });

      const payload: TaskDiffResponse = {
        taskId: task.id,
        fileId: task.file_id,
        status: snapshot?.status ?? task.status,
        summary: snapshot?.summary ?? null,
        operationCount: (snapshot?.operations ?? task.operations).length,
        totalRowsAdded,
        totalRowsRemoved,
        totalCellsChanged,
        sheets,
      };
      res.json(payload);
    } catch (err) {
      next(err);
    }
  });

  // POST /tasks/:id/reply - answer ask_user and resume paused run
  router.post("/:id/reply", async (req: AuthenticatedRequest, res, next) => {
    try {
      const idResult = taskIdParamSchema.safeParse(req.params);
      if (!idResult.success) {
        throw new HttpError(400, "Invalid task ID.", "VALIDATION_ERROR");
      }
      const bodyResult = replyTaskBodySchema.safeParse(req.body);
      if (!bodyResult.success) {
        throw new HttpError(
          400,
          "Invalid reply.",
          "VALIDATION_ERROR",
          bodyResult.error.flatten()
        );
      }

      const task = await assertTaskOwnership(store, idResult.data.id, req.user!.id);
      const state = await runner.getState(task.id);
      if (!state || state.status !== "waiting") {
        throw new HttpError(
          409,
          "This task is not waiting for a reply.",
          "TASK_NOT_WAITING"
        );
      }

      state.messages.push({
        role: "user",
        content: `User answered: ${bodyResult.data.answer}`,
      });

      await runner.enqueue(state);

      const refreshed = (await store.getTaskById(task.id)) ?? task;
      const steps = await store.listTaskSteps(task.id);
      const snapshot = await runner.getState(task.id);
      const statusCode = refreshed.status === "running" ? 202 : 200;
      res.status(statusCode).json(serializeTaskResponse(refreshed, steps, snapshot));
    } catch (err) {
      next(err);
    }
  });

  // POST /tasks/:id/stop - abort an active or waiting run
  router.post("/:id/stop", async (req: AuthenticatedRequest, res, next) => {
    try {
      const idResult = taskIdParamSchema.safeParse(req.params);
      if (!idResult.success) {
        throw new HttpError(400, "Invalid task ID.", "VALIDATION_ERROR");
      }

      const task = await assertTaskOwnership(store, idResult.data.id, req.user!.id);
      await runner.abort(task.id);

      const updated = await store.updateTask(task.id, {
        status: "failed",
        error: "Run stopped by user.",
      });
      res.json({ task: updated });
    } catch (err) {
      next(err);
    }
  });

  // POST /tasks/:id/apply - approve staged changes and save as a NEW version (never overwriting original)
  router.post("/:id/apply", async (req: AuthenticatedRequest, res, next) => {
    try {
      const idResult = taskIdParamSchema.safeParse(req.params);
      if (!idResult.success) {
        throw new HttpError(400, "Invalid task ID.", "VALIDATION_ERROR");
      }

      const task = await assertTaskOwnership(store, idResult.data.id, req.user!.id);
      if (task.status !== "review") {
        throw new HttpError(
          409,
          "Only tasks ready for review can be applied.",
          "TASK_NOT_REVIEWABLE"
        );
      }

      const file = await assertFileOwnership(store, task.file_id, req.user!.id);
      const snapshot = await runner.getState(task.id);
      let workbookToSave = snapshot?.workingWorkbook;

      if (!workbookToSave) {
        // Fallback: replay stored operations against the latest file version
        const latestVersion = await store.getLatestVersion(file.id);
        if (!latestVersion) {
          throw new HttpError(404, "No version found for this file.", "NOT_FOUND");
        }
        const buffer = await store.downloadFile(latestVersion.storage_path);
        const storageExt =
          path.extname(latestVersion.storage_path) || path.extname(file.name);
        const filenameForParse = file.name.toLowerCase().endsWith(storageExt.toLowerCase())
          ? file.name
          : `${file.name}${storageExt}`;
        let wb = await parseSpreadsheetBuffer({
          buffer,
          filename: filenameForParse,
          maxRows: env.maxRows,
          maxFileSizeBytes: env.maxFileSizeBytes,
        });
        for (const op of task.operations) {
          wb = applyOperation(wb, op).workbook;
        }
        workbookToSave = wb;
      }

      const outBuffer = await exportWorkbookToXlsx(workbookToSave);
      const versions = await store.listVersions(file.id);
      const maxNum = versions.reduce((acc, v) => Math.max(acc, v.number), 0);
      const objectKey = `${req.user!.id}/${file.id}/v${maxNum + 1}-${crypto.randomUUID()}.xlsx`;

      const newVersion = await store.addVersion({
        fileId: file.id,
        storagePath: objectKey,
        buffer: outBuffer,
        contentType:
          "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      });

      const updatedTask = await store.updateTask(task.id, {
        status: "applied",
        error: null,
      });
      await runner.remove(task.id);

      res.json({
        task: updatedTask,
        version: {
          id: newVersion.id,
          file_id: newVersion.file_id,
          number: newVersion.number,
          created_at: newVersion.created_at,
        },
      });
    } catch (err) {
      next(err);
    }
  });

  // POST /tasks/:id/reject - discard staged changes without touching file versions
  router.post("/:id/reject", async (req: AuthenticatedRequest, res, next) => {
    try {
      const idResult = taskIdParamSchema.safeParse(req.params);
      if (!idResult.success) {
        throw new HttpError(400, "Invalid task ID.", "VALIDATION_ERROR");
      }

      const task = await assertTaskOwnership(store, idResult.data.id, req.user!.id);
      if (task.status !== "review" && task.status !== "waiting") {
        throw new HttpError(
          409,
          "Only tasks in review or waiting state can be rejected.",
          "TASK_NOT_REJECTABLE"
        );
      }

      const updatedTask = await store.updateTask(task.id, {
        status: "rejected",
      });
      await runner.remove(task.id);
      res.json({ task: updatedTask });
    } catch (err) {
      next(err);
    }
  });

  return router;
}

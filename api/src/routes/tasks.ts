import crypto from "node:crypto";
import { EventEmitter } from "node:events";
import path from "node:path";
import { Router } from "express";
import type { SheetDiffSection, TaskDiffResponse } from "@sheetagent/shared";
import {
  fileIdParamSchema,
  replyTaskBodySchema,
  startTaskBodySchema,
  taskIdParamSchema,
} from "@sheetagent/shared";
import type { ModelAdapter } from "../agent/adapter";
import {
  createInitialAgentState,
  runAgentLoop,
  type AgentLoopState,
} from "../agent/loop";
import type { TaskRegistry } from "../agent/registry";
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
  entry?: { state: AgentLoopState }
) {
  return {
    task: {
      ...task,
      status: entry?.state.status ?? task.status,
      operations: entry?.state.operations ?? task.operations,
      error: entry?.state.error ?? task.error,
    },
    steps,
    summary: entry?.state.summary ?? null,
    pendingQuestion: entry?.state.pendingQuestion ?? null,
    operationResults: entry?.state.operationResults ?? [],
  };
}

export function createFileTasksRouter(deps: {
  store: DataStore;
  env: AppEnv;
  registry: TaskRegistry;
  getAdapter: () => ModelAdapter;
}) {
  const { store, env, registry, getAdapter } = deps;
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

      const task = await store.createTask({
        fileId: file.id,
        userId: req.user!.id,
        request: bodyResult.data.request,
      });

      const state = createInitialAgentState({
        taskId: task.id,
        fileId: file.id,
        userId: req.user!.id,
        request: bodyResult.data.request,
        workbook,
      });

      const emitter = new EventEmitter();
      const abortController = new AbortController();
      registry.set(task.id, { state, abortController, emitter });

      const adapter = getAdapter();
      const finalState = await runAgentLoop({
        state,
        adapter,
        signal: abortController.signal,
        timeoutMs: env.agentRunTimeoutMs,
        callbacks: {
          onStep: async (step) => {
            await store.addTaskStep({
              taskId: task.id,
              step: step.step,
              tool: step.tool,
              input: step.input,
              result: step.result,
            });
            emitter.emit("event", { type: "step", step });
          },
          onStatus: async (s) => {
            await store.updateTask(task.id, {
              status: s.status,
              operations: s.operations,
              error: s.error,
            });
            emitter.emit("event", {
              type: "status",
              status: s.status,
              summary: s.summary,
              pendingQuestion: s.pendingQuestion,
              error: s.error,
            });
          },
        },
      });

      const refreshed = (await store.getTaskById(task.id)) ?? task;
      const steps = await store.listTaskSteps(task.id);
      res.status(201).json(serializeTaskResponse(refreshed, steps, { state: finalState }));
    } catch (err) {
      next(err);
    }
  });

  return router;
}

export function createTasksRouter(deps: {
  store: DataStore;
  env: AppEnv;
  registry: TaskRegistry;
  getAdapter: () => ModelAdapter;
}) {
  const { store, env, registry, getAdapter } = deps;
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
      const entry = registry.get(task.id);
      res.json(serializeTaskResponse(task, steps, entry));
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
      const steps = await store.listTaskSteps(task.id);
      const entry = registry.get(task.id);

      res.setHeader("Content-Type", "text/event-stream");
      res.setHeader("Cache-Control", "no-cache");
      res.setHeader("Connection", "keep-alive");
      res.flushHeaders?.();

      const send = (eventName: string, payload: unknown) => {
        res.write(`event: ${eventName}\ndata: ${JSON.stringify(payload)}\n\n`);
      };

      // Replay persisted steps immediately so late subscribers see full history
      for (const step of steps) {
        send("step", step);
      }
      send("status", {
        status: entry?.state.status ?? task.status,
        summary: entry?.state.summary ?? null,
        pendingQuestion: entry?.state.pendingQuestion ?? null,
        error: entry?.state.error ?? task.error,
      });

      const currentStatus = entry?.state.status ?? task.status;
      if (!entry || ["review", "applied", "rejected", "failed"].includes(currentStatus)) {
        res.end();
        return;
      }

      const onEvent = (evt: { type: string; [key: string]: unknown }) => {
        send(evt.type, evt);
        if (
          evt.type === "status" &&
          typeof evt.status === "string" &&
          ["review", "applied", "rejected", "failed"].includes(evt.status)
        ) {
          entry.emitter.off("event", onEvent);
          res.end();
        }
      };

      entry.emitter.on("event", onEvent);
      req.on("close", () => {
        entry.emitter.off("event", onEvent);
      });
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
      const entry = registry.get(task.id);

      let beforeWb = entry?.state.originalWorkbook;
      let afterWb = entry?.state.workingWorkbook;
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
        for (const r of entry?.state.operationResults ?? []) {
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
        status: entry?.state.status ?? task.status,
        summary: entry?.state.summary ?? null,
        operationCount: (entry?.state.operations ?? task.operations).length,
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
      const entry = registry.get(task.id);
      if (!entry || entry.state.status !== "waiting") {
        throw new HttpError(
          409,
          "This task is not waiting for a reply.",
          "TASK_NOT_WAITING"
        );
      }

      entry.state.messages.push({
        role: "user",
        content: `User answered: ${bodyResult.data.answer}`,
      });
      entry.abortController = new AbortController();

      const adapter = getAdapter();
      const finalState = await runAgentLoop({
        state: entry.state,
        adapter,
        signal: entry.abortController.signal,
        timeoutMs: env.agentRunTimeoutMs,
        callbacks: {
          onStep: async (step) => {
            await store.addTaskStep({
              taskId: task.id,
              step: step.step,
              tool: step.tool,
              input: step.input,
              result: step.result,
            });
            entry.emitter.emit("event", { type: "step", step });
          },
          onStatus: async (s) => {
            await store.updateTask(task.id, {
              status: s.status,
              operations: s.operations,
              error: s.error,
            });
            entry.emitter.emit("event", {
              type: "status",
              status: s.status,
              summary: s.summary,
              pendingQuestion: s.pendingQuestion,
              error: s.error,
            });
          },
        },
      });

      const refreshed = (await store.getTaskById(task.id)) ?? task;
      const steps = await store.listTaskSteps(task.id);
      res.json(serializeTaskResponse(refreshed, steps, { state: finalState }));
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
      const entry = registry.get(task.id);
      if (entry) {
        entry.abortController.abort();
        entry.state.status = "failed";
        entry.state.error = "Run stopped by user.";
        entry.emitter.emit("event", {
          type: "status",
          status: "failed",
          error: entry.state.error,
        });
      }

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
      const entry = registry.get(task.id);
      let workbookToSave = entry?.state.workingWorkbook;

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
      registry.remove(task.id);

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
      registry.remove(task.id);
      res.json({ task: updatedTask });
    } catch (err) {
      next(err);
    }
  });

  return router;
}

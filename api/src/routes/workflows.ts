import { EventEmitter } from "node:events";
import path from "node:path";
import { Router } from "express";
import {
  createWorkflowSchema,
  runWorkflowSchema,
  workflowIdParamSchema,
  type OperationResult,
  type SheetOperation,
} from "@sheetagent/shared";
import { createInitialAgentState } from "../agent/loop";
import type { TaskRegistry } from "../agent/registry";
import { parseSpreadsheetBuffer } from "../engine/import";
import { applyOperation } from "../engine/operations";
import { assertFileOwnership, type AuthenticatedRequest } from "../lib/auth";
import type { AppEnv } from "../lib/env";
import { HttpError, isHttpError } from "../lib/errors";
import type { DataStore } from "../lib/supabase";

export function createWorkflowsRouter(deps: {
  store: DataStore;
  env: AppEnv;
  registry: TaskRegistry;
}) {
  const { store, env, registry } = deps;
  const router = Router();

  // GET /workflows - list saved workflows owned by the current user
  router.get("/", async (req: AuthenticatedRequest, res, next) => {
    try {
      const workflows = await store.listWorkflows(req.user!.id);
      res.json({ workflows });
    } catch (err) {
      next(err);
    }
  });

  // POST /workflows - save a validated workflow
  router.post("/", async (req: AuthenticatedRequest, res, next) => {
    try {
      const parsed = createWorkflowSchema.safeParse(req.body);
      if (!parsed.success) {
        throw new HttpError(
          400,
          "Invalid workflow definition.",
          "VALIDATION_ERROR",
          parsed.error.flatten()
        );
      }

      const workflow = await store.createWorkflow({
        ownerId: req.user!.id,
        name: parsed.data.name,
        operations: parsed.data.operations,
      });

      res.status(201).json({ workflow });
    } catch (err) {
      next(err);
    }
  });

  // POST /workflows/:id/run - rerun a saved workflow on a file and open Review (never auto-saves)
  router.post("/:id/run", async (req: AuthenticatedRequest, res, next) => {
    try {
      const idResult = workflowIdParamSchema.safeParse(req.params);
      if (!idResult.success) {
        throw new HttpError(400, "Invalid workflow ID.", "VALIDATION_ERROR");
      }
      const bodyResult = runWorkflowSchema.safeParse(req.body);
      if (!bodyResult.success) {
        throw new HttpError(
          400,
          "Provide a valid fileId to run this workflow on.",
          "VALIDATION_ERROR"
        );
      }

      const workflow = await store.getWorkflowById(idResult.data.id);
      if (!workflow) {
        throw new HttpError(404, "Workflow not found.", "NOT_FOUND");
      }
      if (workflow.owner_id !== req.user!.id) {
        throw new HttpError(403, "You do not have access to this workflow.", "FORBIDDEN");
      }

      const file = await assertFileOwnership(store, bodyResult.data.fileId, req.user!.id);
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

      const originalWorkbook = await parseSpreadsheetBuffer({
        buffer,
        filename: filenameForParse,
        maxRows: env.maxRows,
        maxFileSizeBytes: env.maxFileSizeBytes,
      });

      const task = await store.createTask({
        fileId: file.id,
        userId: req.user!.id,
        request: `Workflow: ${workflow.name}`,
      });

      let workingWorkbook = originalWorkbook;
      const appliedOps: SheetOperation[] = [];
      const operationResults: OperationResult[] = [];
      const missingIssues: string[] = [];

      for (let i = 0; i < workflow.operations.length; i += 1) {
        const rawOp = workflow.operations[i];
        try {
          const out = applyOperation(workingWorkbook, rawOp);
          workingWorkbook = out.workbook;
          appliedOps.push(rawOp as SheetOperation);
          operationResults.push(out.result);
          await store.addTaskStep({
            taskId: task.id,
            step: i + 1,
            tool: "run_operation",
            input: { operation: rawOp },
            result: out.result,
          });
        } catch (err) {
          const msg = isHttpError(err)
            ? err.message
            : err instanceof Error
              ? err.message
              : "Operation failed.";
          missingIssues.push(`Step ${i + 1}: ${msg}`);
          await store.addTaskStep({
            taskId: task.id,
            step: i + 1,
            tool: "run_operation",
            input: { operation: rawOp },
            result: { error: msg },
          });
        }
      }

      const summary =
        missingIssues.length === 0
          ? `Workflow "${workflow.name}" ran ${appliedOps.length} operation(s). Ready to review.`
          : `Workflow "${workflow.name}" ran ${appliedOps.length} operation(s) with ${missingIssues.length} issue(s): ${missingIssues.join(" | ")}`;

      const status = appliedOps.length > 0 ? "review" : "failed";
      const error = status === "failed" ? missingIssues.join(" | ") : null;

      const state = createInitialAgentState({
        taskId: task.id,
        fileId: file.id,
        userId: req.user!.id,
        request: task.request,
        workbook: originalWorkbook,
      });
      state.workingWorkbook = workingWorkbook;
      state.operations = appliedOps;
      state.operationResults = operationResults;
      state.status = status;
      state.summary = summary;
      state.error = error;

      registry.set(task.id, {
        state,
        abortController: new AbortController(),
        emitter: new EventEmitter(),
      });

      const updatedTask = await store.updateTask(task.id, {
        status,
        operations: appliedOps,
        error,
      });

      res.status(status === "review" ? 201 : 400).json({
        task: updatedTask,
        summary,
        issues: missingIssues,
        operationResults,
      });
    } catch (err) {
      next(err);
    }
  });

  return router;
}

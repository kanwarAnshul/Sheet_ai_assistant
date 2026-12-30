import request from "supertest";
import { describe, expect, it } from "vitest";
import type { ModelAdapter, ModelTurnRequest, ModelTurnResponse } from "../agent/adapter";
import { createInitialAgentState, runAgentLoop } from "../agent/loop";
import { maskSampleValues } from "../agent/mask";
import { createApp } from "../app";
import type { ParsedWorkbook } from "../engine/import";
import { makeMemoryStore, makeTestEnv } from "./test-store";

function scriptedAdapter(
  turns: Array<ModelTurnResponse | ((req: ModelTurnRequest) => ModelTurnResponse)>,
  isHosted = true
): ModelAdapter {
  let idx = 0;
  return {
    provider: "mock",
    isHosted,
    async nextStep(req) {
      const turn = turns[idx] ?? { toolCall: { name: "finish", args: { summary: "Done." } } };
      idx += 1;
      return typeof turn === "function" ? turn(req) : turn;
    },
  };
}

function sampleWorkbook(): ParsedWorkbook {
  return {
    format: "csv",
    warnings: [],
    sheets: [
      {
        name: "Sheet1",
        columns: ["id", "name", "email", "phone"],
        rows: [
          ["1", "  alice  ", "alice@company.test", "+1 555-123-4567"],
          ["1", "alice", "alice@company.test", "+1 555-123-4567"],
          ["2", "bob", "bob@company.test", "5559876543"],
        ],
      },
    ],
  };
}

describe("Phase 3 agent loop, masking, guardrails & tasks API", () => {
  it("masks personal values for hosted models only", () => {
    const raw = ["alice@company.test", "+1 555-123-4567", 123456789, 42, "ok"];
    const masked = maskSampleValues(raw, true);
    expect(masked[0]).toBe("***@company.test");
    expect(masked[1]).toBe("[REDACTED_PHONE]");
    expect(masked[2]).toBe("[REDACTED_ID]");
    expect(masked[3]).toBe(42);
    expect(masked[4]).toBe("ok");

    const local = maskSampleValues(raw, false);
    expect(local).toEqual(raw);
  });

  it("runs a cleaning task end-to-end and saves only after approval", async () => {
    const { store, versions } = makeMemoryStore();
    const adapter = scriptedAdapter([
      { toolCall: { name: "inspect_sheet", args: { sheet: "Sheet1" } } },
      { toolCall: { name: "sample_values", args: { sheet: "Sheet1", column: "email" } } },
      {
        toolCall: {
          name: "run_operation",
          args: {
            operation: { op: "dedupe", sheet: "Sheet1", keys: ["id"], keep: "first" },
          },
        },
      },
      {
        toolCall: {
          name: "run_operation",
          args: {
            operation: {
              op: "clean",
              sheet: "Sheet1",
              columns: ["name"],
              trim: true,
              case: "title",
            },
          },
        },
      },
      { toolCall: { name: "validate", args: { checks: ["row_counts"] } } },
      {
        toolCall: {
          name: "finish",
          args: { summary: "Removed 1 duplicate and trimmed/title-cased names." },
        },
      },
    ]);

    const app = createApp({ store, env: makeTestEnv(), modelAdapter: adapter });

    const upload = await request(app)
      .post("/files")
      .set("Authorization", "Bearer token-alice")
      .attach(
        "file",
        Buffer.from(
          "id,name,email\n1,  alice  ,alice@company.test\n1,alice,alice@company.test\n2,bob,bob@company.test\n",
          "utf8"
        ),
        "staff.csv"
      );
    const fileId = upload.body.file.id as string;

    const startRes = await request(app)
      .post(`/files/${fileId}/tasks`)
      .set("Authorization", "Bearer token-alice")
      .send({ request: "Remove duplicate IDs and clean names." });

    expect(startRes.status).toBe(201);
    expect(startRes.body.task.status).toBe("review");
    expect(startRes.body.steps).toHaveLength(6);
    expect(startRes.body.summary).toContain("Removed 1 duplicate");

    // Verify PII masking occurred in sample_values result sent to hosted model
    const sampleStep = startRes.body.steps.find(
      (s: { tool: string }) => s.tool === "sample_values"
    );
    expect(sampleStep.result.values[0]).toBe("***@company.test");

    // Original file version is still the only version before approval
    expect(versions.get(fileId)).toHaveLength(1);

    const taskId = startRes.body.task.id as string;

    // Cross-user ownership check: Bob cannot view/apply/reject Alice's task
    expect(
      (await request(app).get(`/tasks/${taskId}`).set("Authorization", "Bearer token-bob")).status
    ).toBe(403);
    expect(
      (await request(app).post(`/tasks/${taskId}/apply`).set("Authorization", "Bearer token-bob"))
        .status
    ).toBe(403);

    // Apply creates v2 and leaves v1 intact
    const applyRes = await request(app)
      .post(`/tasks/${taskId}/apply`)
      .set("Authorization", "Bearer token-alice");
    expect(applyRes.status).toBe(200);
    expect(applyRes.body.task.status).toBe("applied");
    expect(applyRes.body.version.number).toBe(2);
    expect(versions.get(fileId)).toHaveLength(2);

    const preview = await request(app)
      .get(`/files/${fileId}/preview`)
      .set("Authorization", "Bearer token-alice");
    expect(preview.body.version).toBe(2);
    expect(preview.body.totalRows).toBe(2);
    expect(preview.body.rows[0][1]).toBe("Alice");
  });

  it("pauses on ask_user, resumes on reply, and supports reject without saving", async () => {
    const { store, versions } = makeMemoryStore();
    const adapter = scriptedAdapter([
      { toolCall: { name: "inspect_sheet", args: { sheet: "Sheet1" } } },
      {
        toolCall: {
          name: "ask_user",
          args: { question: "Keep first or last duplicate?", choices: ["first", "last"] },
        },
      },
      {
        toolCall: {
          name: "finish",
          args: { summary: "Ready to review after your answer." },
        },
      },
    ]);

    const app = createApp({ store, env: makeTestEnv(), modelAdapter: adapter });

    const upload = await request(app)
      .post("/files")
      .set("Authorization", "Bearer token-alice")
      .attach("file", Buffer.from("id,name\n1,A\n", "utf8"), "small.csv");
    const fileId = upload.body.file.id as string;

    const startRes = await request(app)
      .post(`/files/${fileId}/tasks`)
      .set("Authorization", "Bearer token-alice")
      .send({ request: "Deduplicate this sheet." });

    expect(startRes.body.task.status).toBe("waiting");
    expect(startRes.body.pendingQuestion.question).toContain("first or last");
    const taskId = startRes.body.task.id as string;

    const replyRes = await request(app)
      .post(`/tasks/${taskId}/reply`)
      .set("Authorization", "Bearer token-alice")
      .send({ answer: "first" });
    expect(replyRes.status).toBe(200);
    expect(replyRes.body.task.status).toBe("review");

    const rejectRes = await request(app)
      .post(`/tasks/${taskId}/reject`)
      .set("Authorization", "Bearer token-alice");
    expect(rejectRes.status).toBe(200);
    expect(rejectRes.body.task.status).toBe("rejected");
    expect(versions.get(fileId)).toHaveLength(1);
  });

  it("tolerates operation sent as a JSON string (bare-string op regression)", async () => {
    const { store } = makeMemoryStore();
    const adapter = scriptedAdapter([
      {
        toolCall: {
          name: "run_operation",
          args: {
            operation: JSON.stringify({
              op: "clean",
              sheet: "Sheet1",
              columns: ["name"],
              trim: true,
            }),
          },
        } as unknown as { name: string; args: unknown },
      },
      { toolCall: { name: "finish", args: { summary: "Cleaned via string operation." } } },
    ]);
    const app = createApp({ store, env: makeTestEnv(), modelAdapter: adapter });

    const upload = await request(app)
      .post("/files")
      .set("Authorization", "Bearer token-alice")
      .attach(
        "file",
        Buffer.from("id,name\n1,  alice  \n2,bob\n", "utf8"),
        "people.csv"
      );
    expect(upload.status).toBe(201);

    const startRes = await request(app)
      .post(`/files/${upload.body.file.id}/tasks`)
      .set("Authorization", "Bearer token-alice")
      .send({ request: "Trim whitespace in the name column." });
    expect(startRes.status).toBe(201);
    expect(startRes.body.task.status).toBe("review");
    expect(startRes.body.task.operations[0].op).toBe("clean");
  });

  it("rejects empty create_sheet and recovers when the retry populates rows", async () => {
    const { store } = makeMemoryStore();
    const adapter = scriptedAdapter([
      {
        toolCall: {
          name: "run_operation",
          args: {
            operation: {
              op: "create_sheet",
              name: "Plan",
              columns: ["Day", "Topic"],
              rows: [],
            },
          },
        },
      },
      {
        toolCall: {
          name: "run_operation",
          args: {
            operation: {
              op: "create_sheet",
              name: "Plan",
              columns: ["Day", "Topic"],
              rows: [
                ["Monday", "Intro"],
                ["Tuesday", "Basics"],
              ],
            },
          },
        },
      },
      { toolCall: { name: "finish", args: { summary: "Created Plan with 2 rows after retry." } } },
    ]);
    const app = createApp({ store, env: makeTestEnv(), modelAdapter: adapter });

    const upload = await request(app)
      .post("/files")
      .set("Authorization", "Bearer token-alice")
      .attach("file", Buffer.from("id,name\n1,alice\n", "utf8"), "people.csv");
    expect(upload.status).toBe(201);

    const startRes = await request(app)
      .post(`/files/${upload.body.file.id}/tasks`)
      .set("Authorization", "Bearer token-alice")
      .send({ request: "Create a Plan sheet with Day and Topic columns and 2 rows." });
    expect(startRes.status).toBe(201);
    expect(startRes.body.task.status).toBe("review");
    expect(startRes.body.task.operations[0].op).toBe("create_sheet");
    expect(startRes.body.task.operations[0].rows).toHaveLength(2);
  });

  it("append_rows adds records to an existing sheet (attachment-task regression)", async () => {
    const { store } = makeMemoryStore();
    const adapter = scriptedAdapter([
      {
        toolCall: {
          name: "run_operation",
          args: {
            operation: {
              op: "append_rows",
              sheet: "Sheet1",
              rows: [[3, "Priya Sharma", "Friday"]],
            },
          },
        },
      },
      { toolCall: { name: "finish", args: { summary: "Appended trainer row." } } },
    ]);
    const app = createApp({ store, env: makeTestEnv(), modelAdapter: adapter });

    const upload = await request(app)
      .post("/files")
      .set("Authorization", "Bearer token-alice")
      .attach("file", Buffer.from("id,name,day\n1,alice,Monday\n", "utf8"), "plan.csv");
    expect(upload.status).toBe(201);

    const startRes = await request(app)
      .post(`/files/${upload.body.file.id}/tasks`)
      .set("Authorization", "Bearer token-alice")
      .send({ request: "Add a row for Priya Sharma on Friday." });
    expect(startRes.status).toBe(201);
    expect(startRes.body.task.status).toBe("review");
    expect(startRes.body.task.operations[0].op).toBe("append_rows");

    const applyRes = await request(app)
      .post(`/tasks/${startRes.body.task.id}/apply`)
      .set("Authorization", "Bearer token-alice");
    expect(applyRes.status).toBe(200);

    const preview = await request(app)
      .get(`/files/${upload.body.file.id}/preview?sheet=Sheet1&page=1&pageSize=50`)
      .set("Authorization", "Bearer token-alice");
    expect(preview.status).toBe(200);
    expect(JSON.stringify(preview.body)).toContain("Priya Sharma");
  });

  it("enforces max steps, max 2 retries, unknown tool rejection, and abort", async () => {
    // Max 25 steps (must fit multi-sheet inspection + operations + finish)
    const loopState = createInitialAgentState({
      taskId: "t1",
      fileId: "f1",
      userId: "u1",
      request: "Keep inspecting forever",
      workbook: sampleWorkbook(),
    });
    const endless = scriptedAdapter(
      Array.from({ length: 30 }, () => ({
        toolCall: { name: "inspect_sheet", args: { sheet: "Sheet1" } },
      }))
    );
    const afterSteps = await runAgentLoop({ state: loopState, adapter: endless });
    expect(afterSteps.status).toBe("failed");
    expect(afterSteps.stepCount).toBe(25);
    expect(afterSteps.error).toContain("maximum step limit");

    // Max 2 retries on unknown tool / AI-written code attempt
    const retryState = createInitialAgentState({
      taskId: "t2",
      fileId: "f1",
      userId: "u1",
      request: "Run code",
      workbook: sampleWorkbook(),
    });
    const badTools = scriptedAdapter([
      { toolCall: { name: "run_js", args: { code: "1+1" } } },
      { toolCall: { name: "run_js", args: { code: "1+1" } } },
      { toolCall: { name: "run_js", args: { code: "1+1" } } },
    ]);
    const afterRetries = await runAgentLoop({ state: retryState, adapter: badTools });
    expect(afterRetries.status).toBe("failed");
    expect(afterRetries.error).toContain("after 2 retries");
    expect(afterRetries.stepCount).toBe(3);

    // Abort / Stop signal
    const abortState = createInitialAgentState({
      taskId: "t3",
      fileId: "f1",
      userId: "u1",
      request: "Stop me",
      workbook: sampleWorkbook(),
    });
    const controller = new AbortController();
    controller.abort();
    const afterAbort = await runAgentLoop({
      state: abortState,
      adapter: endless,
      signal: controller.signal,
    });
    expect(afterAbort.status).toBe("failed");
    expect(afterAbort.error).toContain("stopped by user");
  });
});

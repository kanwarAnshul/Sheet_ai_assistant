import request from "supertest";
import { describe, expect, it } from "vitest";
import type { ModelAdapter } from "../agent/adapter";
import { createApp } from "../app";
import { ALICE_ID, makeMemoryStore, makeTestEnv } from "./test-store";

describe("Phase 4 review diff, SSE events, workflows & admin panel", () => {
  it("streams task events via SSE and returns before/after diff counts", async () => {
    const { store } = makeMemoryStore();
    const adapter: ModelAdapter = {
      provider: "mock",
      isHosted: false,
      async nextStep(req) {
        const stepCount = req.messages.filter((m) => m.role === "tool").length;
        if (stepCount === 0) {
          return {
            toolCall: {
              name: "run_operation",
              args: {
                operation: {
                  op: "clean",
                  sheet: "Sheet1",
                  columns: ["name"],
                  trim: true,
                  case: "upper",
                },
              },
            },
          };
        }
        return {
          toolCall: { name: "finish", args: { summary: "Upper-cased names." } },
        };
      },
    };

    const app = createApp({ store, env: makeTestEnv(), modelAdapter: adapter });

    const upload = await request(app)
      .post("/files")
      .set("Authorization", "Bearer token-alice")
      .attach("file", Buffer.from("id,name\n1,  alice  \n2,bob\n", "utf8"), "people.csv");
    const fileId = upload.body.file.id as string;

    const startRes = await request(app)
      .post(`/files/${fileId}/tasks`)
      .set("Authorization", "Bearer token-alice")
      .send({ request: "Clean names" });
    const taskId = startRes.body.task.id as string;

    const eventsRes = await request(app)
      .get(`/tasks/${taskId}/events`)
      .set("Authorization", "Bearer token-alice");
    expect(eventsRes.status).toBe(200);
    expect(eventsRes.headers["content-type"]).toContain("text/event-stream");
    expect(eventsRes.text).toContain("event: step");
    expect(eventsRes.text).toContain("event: status");

    const diffRes = await request(app)
      .get(`/tasks/${taskId}/diff`)
      .set("Authorization", "Bearer token-alice");
    expect(diffRes.status).toBe(200);
    expect(diffRes.body.operationCount).toBe(1);
    expect(diffRes.body.totalCellsChanged).toBe(2);
    expect(diffRes.body.sheets[0].status).toBe("modified");
    expect(diffRes.body.sheets[0].beforeSample[0][1]).toBe("  alice  ");
    expect(diffRes.body.sheets[0].afterSample[0][1]).toBe("ALICE");

    // Ownership check on diff and SSE
    expect(
      (await request(app).get(`/tasks/${taskId}/diff`).set("Authorization", "Bearer token-bob"))
        .status
    ).toBe(403);
    expect(
      (await request(app).get(`/tasks/${taskId}/events`).set("Authorization", "Bearer token-bob"))
        .status
    ).toBe(403);
  });

  it("saves workflows, reruns into review, reports missing columns, and enforces ownership", async () => {
    const { store, versions } = makeMemoryStore();
    const app = createApp({ store, env: makeTestEnv() });

    const saveRes = await request(app)
      .post("/workflows")
      .set("Authorization", "Bearer token-alice")
      .send({
        name: "Clean staff names",
        operations: [
          {
            op: "clean",
            sheet: "Sheet1",
            columns: ["name"],
            trim: true,
            case: "title",
          },
          {
            op: "drop",
            sheet: "Sheet1",
            columns: ["missing_col"],
          },
        ],
      });
    expect(saveRes.status).toBe(201);
    const wfId = saveRes.body.workflow.id as string;

    // Bob cannot see or run Alice's workflow
    const bobList = await request(app)
      .get("/workflows")
      .set("Authorization", "Bearer token-bob");
    expect(bobList.body.workflows).toEqual([]);

    const upload = await request(app)
      .post("/files")
      .set("Authorization", "Bearer token-alice")
      .attach("file", Buffer.from("id,name\n1,  carol \n", "utf8"), "new.csv");
    const fileId = upload.body.file.id as string;

    expect(
      (
        await request(app)
          .post(`/workflows/${wfId}/run`)
          .set("Authorization", "Bearer token-bob")
          .send({ fileId })
      ).status
    ).toBe(403);

    const runRes = await request(app)
      .post(`/workflows/${wfId}/run`)
      .set("Authorization", "Bearer token-alice")
      .send({ fileId });
    expect(runRes.status).toBe(201);
    expect(runRes.body.task.status).toBe("review");
    expect(runRes.body.issues).toHaveLength(1);
    expect(runRes.body.issues[0]).toContain("missing_col");
    // Original file is NOT overwritten until user approves
    expect(versions.get(fileId)).toHaveLength(1);
  });

  it("restricts /admin endpoints to admins and supports invite, list, remove, and logs", async () => {
    const { store } = makeMemoryStore();
    const app = createApp({ store, env: makeTestEnv() });

    // Member gets 403 on every admin route
    expect(
      (await request(app).get("/admin/users").set("Authorization", "Bearer token-bob")).status
    ).toBe(403);
    expect(
      (
        await request(app)
          .post("/admin/invites")
          .set("Authorization", "Bearer token-bob")
          .send({ email: "new@example.test", role: "member" })
      ).status
    ).toBe(403);
    expect(
      (await request(app).get("/admin/logs").set("Authorization", "Bearer token-bob")).status
    ).toBe(403);

    // Admin can invite, list, inspect logs, cannot delete self, and can remove others
    const inviteRes = await request(app)
      .post("/admin/invites")
      .set("Authorization", "Bearer token-alice")
      .send({ email: "carol@example.test", name: "Carol Dummy", role: "member" });
    expect(inviteRes.status).toBe(201);
    const invitedId = inviteRes.body.user.id as string;

    const usersRes = await request(app)
      .get("/admin/users")
      .set("Authorization", "Bearer token-alice");
    expect(usersRes.status).toBe(200);
    expect(usersRes.body.users).toHaveLength(3);
    expect(usersRes.body.limits.maxFileSizeMb).toBe(10);

    const selfDelete = await request(app)
      .delete(`/admin/users/${ALICE_ID}`)
      .set("Authorization", "Bearer token-alice");
    expect(selfDelete.status).toBe(400);

    const removeRes = await request(app)
      .delete(`/admin/users/${invitedId}`)
      .set("Authorization", "Bearer token-alice");
    expect(removeRes.status).toBe(200);

    const logsRes = await request(app)
      .get("/admin/logs")
      .set("Authorization", "Bearer token-alice");
    expect(logsRes.status).toBe(200);
    expect(Array.isArray(logsRes.body.logs)).toBe(true);
  });
});

import request from "supertest";
import { describe, expect, it } from "vitest";
import { createApp } from "../app";
import { makeMemoryStore, makeTestEnv } from "./test-store";

describe("Public sign-up (POST /auth/signup)", () => {
  it("creates a member account that can then use the API", async () => {
    const { store } = makeMemoryStore();
    const app = createApp({ store, env: makeTestEnv() });

    const res = await request(app)
      .post("/auth/signup")
      .send({ name: "New Person", email: "new@example.test", password: "password123" });

    expect(res.status).toBe(201);
    expect(res.body.user.role).toBe("member");
    expect(res.body.user.email).toBe("new@example.test");
    expect(res.body.user.name).toBe("New Person");

    const me = await request(app)
      .get("/me")
      .set("Authorization", `Bearer token-${res.body.user.id}`);
    expect(me.status).toBe(200);
    expect(me.body.user.role).toBe("member");
  });

  it("defaults the name from the email prefix when omitted", async () => {
    const { store } = makeMemoryStore();
    const app = createApp({ store, env: makeTestEnv() });

    const res = await request(app)
      .post("/auth/signup")
      .send({ email: "noname@example.test", password: "password123" });

    expect(res.status).toBe(201);
    expect(res.body.user.name).toBe("noname");
  });

  it("rejects duplicate emails with 409", async () => {
    const { store } = makeMemoryStore();
    const app = createApp({ store, env: makeTestEnv() });

    const first = await request(app)
      .post("/auth/signup")
      .send({ email: "dup@example.test", password: "password123" });
    expect(first.status).toBe(201);

    const second = await request(app)
      .post("/auth/signup")
      .send({ email: "dup@example.test", password: "password123" });
    expect(second.status).toBe(409);
    expect(second.body.code).toBe("EMAIL_EXISTS");
  });

  it("rejects weak passwords and invalid emails with 400", async () => {
    const { store } = makeMemoryStore();
    const app = createApp({ store, env: makeTestEnv() });

    const weak = await request(app)
      .post("/auth/signup")
      .send({ email: "weak@example.test", password: "short" });
    expect(weak.status).toBe(400);
    expect(weak.body.code).toBe("VALIDATION_ERROR");

    const badEmail = await request(app)
      .post("/auth/signup")
      .send({ email: "not-an-email", password: "password123" });
    expect(badEmail.status).toBe(400);
    expect(badEmail.body.code).toBe("VALIDATION_ERROR");
  });
});

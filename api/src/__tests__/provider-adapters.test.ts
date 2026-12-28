import { describe, expect, it, vi } from "vitest";
import {
  GeminiAdapter,
  GroqAdapter,
  OpenRouterAdapter,
  CloudflareAdapter,
  NimAdapter,
  HfAdapter,
  MuseAdapter,
  FallbackModelAdapter,
  createModelAdapter,
} from "../agent/adapter";
import { makeTestEnv } from "./test-store";
import { HttpError } from "../lib/errors";

const mockRequest = {
  systemPrompt: "You are a helpful assistant.",
  messages: [{ role: "user" as const, content: "hello" }],
  tools: [],
};

describe("Provider adapters — error boundaries", () => {
  it("GroqAdapter throws AI_PROVIDER_ERROR with status on 429 quota", async () => {
    global.fetch = vi.fn().mockResolvedValue({
      ok: false,
      status: 429,
      text: async () => "quota exceeded",
    }) as unknown as typeof fetch;
    const adapter = new GroqAdapter("https://api.groq.com/openai/v1", "test-key", "mixtral-8x7b-512");
    await expect(adapter.nextStep(mockRequest)).rejects.toMatchObject({
      status: 502,
      code: "AI_PROVIDER_ERROR",
    });
  });

  it("OpenRouterAdapter throws AI_PROVIDER_ERROR on 500", async () => {
    global.fetch = vi.fn().mockResolvedValue({
      ok: false,
      status: 500,
      text: async () => "server error",
    }) as unknown as typeof fetch;
    const adapter = new OpenRouterAdapter("https://openrouter.ai/api/v1", "test-key", "openrouter-gpt-3.5-turbo");
    await expect(adapter.nextStep(mockRequest)).rejects.toMatchObject({
      status: 502,
      code: "AI_PROVIDER_ERROR",
    });
  });

  it("CloudflareAdapter throws AI_PROVIDER_ERROR on invalid token", async () => {
    global.fetch = vi.fn().mockResolvedValue({
      ok: false,
      status: 403,
      text: async () => "invalid token",
    }) as unknown as typeof fetch;
    const adapter = new CloudflareAdapter("https://api.cloudflare.com/client/v4", "account-id", "bad-token", "@cf/llama-3-8b");
    await expect(adapter.nextStep(mockRequest)).rejects.toMatchObject({
      status: 502,
      code: "AI_PROVIDER_ERROR",
    });
  });

  it("NimAdapter throws AI_PROVIDER_ERROR on network failure", async () => {
    global.fetch = vi.fn().mockRejectedValue(new TypeError("fetch failed")) as unknown as typeof fetch;
    const adapter = new NimAdapter("https://integrate.api.nvidia.com/v1", "nvapi-test", "meta/llama-3.1-8b-instruct");
    await expect(adapter.nextStep(mockRequest)).rejects.toMatchObject({
      status: 502,
      code: "AI_PROVIDER_ERROR",
    });
  });

  it("HfAdapter throws AI_PROVIDER_ERROR on 404 model", async () => {
    global.fetch = vi.fn().mockResolvedValue({
      ok: false,
      status: 404,
      text: async () => "model not found",
    }) as unknown as typeof fetch;
    const adapter = new HfAdapter("https://router.huggingface.co/v1", "hf_test", "mistralai/Mistral-7B");
    await expect(adapter.nextStep(mockRequest)).rejects.toMatchObject({
      status: 502,
      code: "AI_PROVIDER_ERROR",
    });
  });

  it("MuseAdapter throws AI_PROVIDER_ERROR on 429 quota", async () => {
    global.fetch = vi.fn().mockResolvedValue({
      ok: false,
      status: 429,
      text: async () => "rate limit exceeded",
    }) as unknown as typeof fetch;
    const adapter = new MuseAdapter("https://muse.example/v1", "LLM_test_key", "default");
    await expect(adapter.nextStep(mockRequest)).rejects.toMatchObject({
      status: 502,
      code: "AI_PROVIDER_ERROR",
    });
  });
});

describe("createModelAdapter — provider wiring (no network calls)", () => {
  it("builds a Groq adapter when key is provided", () => {
    const adapter = createModelAdapter(
      makeTestEnv({
        aiProvider: "groq",
        aiModel: "mixtral-8x7b-512",
        aiFallbacks: [],
        groqApiKey: "valid-groq-key",
      })
    );
    expect(adapter).toBeInstanceOf(GroqAdapter);
    expect((adapter as GroqAdapter).provider).toBe("groq");
  });

  it("builds an OpenRouter adapter when key is provided", () => {
    const adapter = createModelAdapter(
      makeTestEnv({
        aiProvider: "openrouter",
        aiModel: "openrouter-gpt-3.5-turbo",
        aiFallbacks: [],
        openrouterApiKey: "valid-openrouter-key",
      })
    );
    // Verified OpenRouter fallbacks are always appended, so a valid
    // OpenRouter key yields a chain headed by the configured model.
    expect(adapter).toBeInstanceOf(FallbackModelAdapter);
    const first = (adapter as unknown as { adapters: unknown[] }).adapters[0];
    expect(first).toBeInstanceOf(OpenRouterAdapter);
    expect((adapter as OpenRouterAdapter).provider).toBe("openrouter");
  });

  it("builds a Cloudflare adapter when token+account are provided", () => {
    const adapter = createModelAdapter(
      makeTestEnv({
        aiProvider: "cloudflare",
        aiModel: "@cf/llama-3-8b",
        aiFallbacks: [],
        cloudflareApiToken: "valid-token",
        cloudflareAccountId: "valid-account-id",
      })
    );
    expect(adapter).toBeInstanceOf(CloudflareAdapter);
    expect((adapter as CloudflareAdapter).provider).toBe("cloudflare");
  });

  it("builds a Nim adapter when key is provided", () => {
    const adapter = createModelAdapter(
      makeTestEnv({
        aiProvider: "nim",
        aiModel: "meta/llama-3.1-8b-instruct",
        aiFallbacks: [],
        nimApiKey: "valid-nvapi-key",
      })
    );
    // Verified NIM fallbacks are always appended (see OpenRouter case).
    expect(adapter).toBeInstanceOf(FallbackModelAdapter);
    const first = (adapter as unknown as { adapters: unknown[] }).adapters[0];
    expect(first).toBeInstanceOf(NimAdapter);
    expect((adapter as NimAdapter).provider).toBe("nim");
  });

  it("builds an Hf adapter when key is provided", () => {
    const adapter = createModelAdapter(
      makeTestEnv({
        aiProvider: "hf",
        aiModel: "mistralai/Mistral-7B",
        aiFallbacks: [],
        hfApiToken: "valid-hf-key",
      })
    );
    expect(adapter).toBeInstanceOf(HfAdapter);
    expect((adapter as HfAdapter).provider).toBe("hf");
  });

  it("builds a Muse adapter when base URL and key are provided", () => {
    const adapter = createModelAdapter(
      makeTestEnv({
        aiProvider: "muse",
        aiModel: "default",
        aiFallbacks: [],
        museUrl: "https://muse.example/v1",
        museApiKey: "LLM_12345_secret",
      })
    );
    expect(adapter).toBeInstanceOf(MuseAdapter);
    expect((adapter as MuseAdapter).provider).toBe("muse");
  });

  it("skips Muse when MUSE_URL is empty so the key is never sent anywhere", () => {
    expect(() =>
      createModelAdapter(
        makeTestEnv({
          aiProvider: "muse",
          aiModel: "default",
          aiFallbacks: [],
          museUrl: "",
          museApiKey: "LLM_12345_secret",
        })
      )
    ).toThrow(HttpError);
  });

  it("preserves Gemini thought_signature round-trip (required by Gemini 3.x tool use)", async () => {
    const bodies: Array<Record<string, unknown>> = [];
    global.fetch = vi.fn(async (_url: unknown, init?: { body?: string }) => {
      bodies.push(JSON.parse(init?.body ?? "{}") as Record<string, unknown>);
      return {
        ok: true,
        status: 200,
        json: async () => ({
          candidates: [
            {
              content: {
                parts: [
                  {
                    thoughtSignature: "sig-abc123",
                    functionCall: { name: "inspect_sheet", args: { sheet: "Sheet1" } },
                  },
                ],
              },
            },
          ],
        }),
      };
    }) as unknown as typeof fetch;

    const adapter = new GeminiAdapter("test-key", "gemini-3.5-flash");
    const first = await adapter.nextStep({
      systemPrompt: "sys",
      messages: [{ role: "user", content: "inspect" }],
      tools: [],
    });
    expect(first.toolCall?.thoughtSignature).toBe("sig-abc123");

    // Echoing the stored call back must include the signature verbatim.
    await adapter.nextStep({
      systemPrompt: "sys",
      messages: [
        { role: "user", content: "inspect" },
        { role: "assistant", toolCall: first.toolCall },
        { role: "tool", name: "inspect_sheet", result: { ok: true } },
      ],
      tools: [],
    });
    const secondBody = JSON.stringify(bodies[1]);
    expect(secondBody).toContain('"thoughtSignature":"sig-abc123"');
    expect(secondBody).toContain('"name":"inspect_sheet"');
  });

  it("skips providers with placeholder keys and fails with AI_CONFIG_ERROR", () => {
    expect(() =>
      createModelAdapter(
        makeTestEnv({
          aiProvider: "gemini",
          aiModel: "gemini-2.5-flash-lite",
          aiFallbacks: [
            { provider: "groq", model: "mixtral" },
            { provider: "openrouter", model: "free-model" },
          ],
          geminiApiKey: "PLACEHOLDER",
          groqApiKey: "PLACEHOLDER",
          openrouterApiKey: "PLACEHOLDER",
        })
      )
    ).toThrow(HttpError);
  });
});
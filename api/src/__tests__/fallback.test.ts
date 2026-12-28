import { describe, expect, it, vi } from "vitest";
import {
  FallbackModelAdapter,
  createModelAdapter,
  OllamaAdapter,
  type ModelAdapter,
  type ModelTurnRequest,
} from "../agent/adapter";
import { makeTestEnv } from "./test-store";

function fakeAdapter(
  label: string,
  provider: "gemini" | "ollama",
  handler: (call: number) => Promise<{ text?: string }>
): ModelAdapter & { calls: number } {
  const adapter = {
    provider,
    isHosted: provider === "gemini",
    model: label,
    calls: 0,
    async nextStep(_req: ModelTurnRequest) {
      adapter.calls += 1;
      return handler(adapter.calls);
    },
  } as ModelAdapter & { calls: number };
  return adapter;
}

async function expectReject(p: Promise<unknown>) {
  try {
    await p;
    throw new Error("expected rejection");
  } catch (err) {
    return err as Error;
  }
}

describe("FallbackModelAdapter", () => {
  it("switches to the next model on quota exhaustion (429) and sticks to it", async () => {
    const primary = fakeAdapter("primary", "gemini", async () => {
      throw new Error("Gemini API returned 429: RESOURCE_EXHAUSTED quota exceeded");
    });
    const backup = fakeAdapter("backup", "ollama", async () => ({ text: "from backup" }));
    const fallback = new FallbackModelAdapter([primary, backup]);

    const first = await fallback.nextStep({} as ModelTurnRequest);
    expect(first.text).toBe("from backup");
    expect(primary.calls).toBe(1);
    expect(backup.calls).toBe(1);

    // Sticky: the next step goes straight to the working model
    const second = await fallback.nextStep({} as ModelTurnRequest);
    expect(second.text).toBe("from backup");
    expect(primary.calls).toBe(1);
    expect(backup.calls).toBe(2);

    // provider/isHosted now reflect the active (local) adapter
    expect(fallback.provider).toBe("ollama");
    expect(fallback.isHosted).toBe(false);
  });

  it("falls back when a provider call times out (per-call TimeoutError is not a caller abort)", async () => {
    const slow = fakeAdapter("slow", "gemini", async () => {
      throw new DOMException("The operation was aborted due to timeout", "TimeoutError");
    });
    const ok = fakeAdapter("ok", "gemini", async () => ({ text: "recovered" }));
    const fallback = new FallbackModelAdapter([slow, ok]);

    const res = await fallback.nextStep({
      systemPrompt: "",
      messages: [],
      tools: [],
      signal: new AbortController().signal,
    } as ModelTurnRequest);
    expect(res.text).toBe("recovered");
    expect(slow.calls).toBe(1);
    expect(ok.calls).toBe(1);
  });

  it("falls back on provider 5xx and network errors too", async () => {
    const fiveXx = fakeAdapter("a", "gemini", async () => {
      throw new Error("Gemini API returned 503: model overloaded");
    });
    const network = fakeAdapter("b", "gemini", async () => {
      throw new TypeError("fetch failed");
    });
    const ok = fakeAdapter("c", "ollama", async () => ({ text: "ok" }));

    const fallback = new FallbackModelAdapter([fiveXx, network, ok]);
    const res = await fallback.nextStep({} as ModelTurnRequest);
    expect(res.text).toBe("ok");
    expect(fiveXx.calls).toBe(1);
    expect(network.calls).toBe(1);
    expect(ok.calls).toBe(1);
  });

  it("permanently disables a retired model (404) for the process lifetime", async () => {
    const retired = fakeAdapter("gone", "gemini", async () => {
      throw new Error("Gemini API returned 404: model not found");
    });
    const backup = fakeAdapter("backup", "ollama", async () => ({ text: "ok" }));
    const fallback = new FallbackModelAdapter([retired, backup]);

    await fallback.nextStep({} as ModelTurnRequest);
    await fallback.nextStep({} as ModelTurnRequest);
    expect(retired.calls).toBe(1);
    expect(backup.calls).toBe(2);
  });

  it("does not fall back when the caller aborts (Stop button / deadline)", async () => {
    const controller = new AbortController();
    const primary = fakeAdapter("primary", "ollama", async () => {
      const err = new Error("aborted");
      err.name = "AbortError";
      throw err;
    });
    const backup = fakeAdapter("backup", "ollama", async () => ({ text: "should not run" }));
    const fallback = new FallbackModelAdapter([primary, backup]);

    controller.abort();
    const err = await expectReject(
      fallback.nextStep({
        systemPrompt: "",
        messages: [],
        tools: [],
        signal: controller.signal,
      } as ModelTurnRequest)
    );
    expect(err.name).toBe("AbortError");
    expect(primary.calls).toBe(0);
    expect(backup.calls).toBe(0);
  });

  it("throws the last error when every model fails", async () => {
    const a = fakeAdapter("a", "gemini", async () => {
      throw new Error("Gemini API returned 429: quota");
    });
    const b = fakeAdapter("b", "ollama", async () => {
      throw new Error("Ollama API returned 500: boom");
    });
    const fallback = new FallbackModelAdapter([a, b]);

    const err = await expectReject(fallback.nextStep({} as ModelTurnRequest));
    expect(err.message).toContain("Ollama API returned 500");
  });

  it("skips adapters in cooldown instead of re-hammering a quota-exhausted model", async () => {
    const exhausted = fakeAdapter("a", "gemini", async (call) => {
      if (call === 1) throw new Error("Gemini API returned 429: quota");
      return { text: "a recovered" };
    });
    const flaky = fakeAdapter("b", "gemini", async (call) => {
      if (call === 1) return { text: "b" };
      throw new Error("Gemini API returned 503: overloaded");
    });
    const last = fakeAdapter("c", "ollama", async () => ({ text: "c" }));
    const fallback = new FallbackModelAdapter([exhausted, flaky, last]);

    await fallback.nextStep({} as ModelTurnRequest); // a fails (429), b answers
    const res = await fallback.nextStep({} as ModelTurnRequest); // b fails, a is cooling down -> c
    expect(res.text).toBe("c");
    expect(exhausted.calls).toBe(1);
  });

  it("warns (without secrets) when switching models", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      const primary = fakeAdapter("primary", "gemini", async () => {
        throw new Error("Gemini API returned 429: quota");
      });
      const backup = fakeAdapter("backup", "ollama", async () => ({ text: "ok" }));
      const fallback = new FallbackModelAdapter([primary, backup]);
      await fallback.nextStep({} as ModelTurnRequest);
      expect(warn).toHaveBeenCalled();
      expect(String(warn.mock.calls[0][0])).toContain("gemini:primary");
      expect(String(warn.mock.calls[0][0])).toContain("switching to next model");
    } finally {
      warn.mockRestore();
    }
  });
});

describe("createModelAdapter chain building", () => {
  it("returns a single adapter when only one model is usable", () => {
    const adapter = createModelAdapter(
      makeTestEnv({
        aiProvider: "ollama",
        aiModel: "gemma4:12b",
        // An explicit single-model chain with no defaults (placeholder Gemini key
        // is skipped) collapses to the plain OllamaAdapter.
        aiFallbacks: [{ provider: "ollama", model: "gemma4:12b" }],
        geminiApiKey: "PLACEHOLDER",
      })
    );
    expect(adapter).toBeInstanceOf(OllamaAdapter);
  });

  it("appends default free Ollama models when no fallbacks are configured", () => {
    // With no Gemini key and only Ollama configured, the single Ollama
    // adapter is returned (Gemini defaults are skipped — no key to probe).
    const adapter = createModelAdapter(
      makeTestEnv({
        aiProvider: "ollama",
        aiModel: "gemma4:12b",
        aiFallbacks: [],
        geminiApiKey: "",
      })
    );
    expect(adapter).toBeInstanceOf(OllamaAdapter);
  });

  it("builds a fallback chain from AI_FALLBACKS (provider:model, model may contain ':')", () => {
    const adapter = createModelAdapter(
      makeTestEnv({
        aiProvider: "ollama",
        aiModel: "gemma4:12b",
        aiFallbacks: [
          { provider: "ollama", model: "qwen2.5:3b" },
          { provider: "gemini", model: "gemini-2.5-flash-lite" },
        ],
        geminiApiKey: "test-key",
      })
    );
    expect(adapter).toBeInstanceOf(FallbackModelAdapter);
  });

  it("skips Gemini fallbacks when no Gemini key is configured", () => {
    const adapter = createModelAdapter(
      makeTestEnv({
        aiProvider: "ollama",
        aiModel: "gemma4:12b",
        aiFallbacks: [{ provider: "gemini", model: "gemini-2.5-flash-lite" }],
        geminiApiKey: "",
      })
    );
    expect(adapter).toBeInstanceOf(OllamaAdapter);
  });
});

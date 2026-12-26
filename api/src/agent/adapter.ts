import type { AppEnv } from "../lib/env";
import { HttpError } from "../lib/errors";
import type { ToolDefinition } from "./tools";

export type AgentMessage =
  | { role: "user"; content: string }
  | {
      role: "assistant";
      content?: string;
      toolCall?: { name: string; args: unknown };
    }
  | {
      role: "tool";
      name: string;
      result: unknown;
    };

export interface ModelTurnRequest {
  systemPrompt: string;
  messages: AgentMessage[];
  tools: ToolDefinition[];
  signal?: AbortSignal;
}

export interface ModelTurnResponse {
  text?: string;
  toolCall?: { name: string; args: unknown };
}

export interface ModelAdapter {
  readonly provider: "gemini" | "ollama" | "mock";
  readonly isHosted: boolean;
  nextStep(req: ModelTurnRequest): Promise<ModelTurnResponse>;
}

/**
 * Gemini REST API adapter (server-only GEMINI_API_KEY).
 * Supports standard function calling with JSON tool declarations.
 */
export class GeminiAdapter implements ModelAdapter {
  public readonly provider = "gemini" as const;
  public readonly isHosted = true;

  constructor(
    private readonly apiKey: string,
    public readonly model: string
  ) {
    if (!apiKey) {
      throw new HttpError(
        500,
        "GEMINI_API_KEY is not configured on the server.",
        "AI_CONFIG_ERROR"
      );
    }
  }

  async nextStep(req: ModelTurnRequest): Promise<ModelTurnResponse> {
    const contents = req.messages.map((msg) => {
      if (msg.role === "user") {
        return { role: "user", parts: [{ text: msg.content }] };
      }
      if (msg.role === "assistant") {
        const parts: unknown[] = [];
        if (msg.content) parts.push({ text: msg.content });
        if (msg.toolCall) {
          parts.push({
            functionCall: { name: msg.toolCall.name, args: msg.toolCall.args ?? {} },
          });
        }
        return { role: "model", parts };
      }
      return {
        role: "user",
        parts: [
          {
            functionResponse: {
              name: msg.name,
              response: { result: msg.result },
            },
          },
        ],
      };
    });

    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
      this.model
    )}:generateContent?key=${encodeURIComponent(this.apiKey)}`;

    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      signal: req.signal,
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: req.systemPrompt }] },
        contents,
        tools: [
          {
            functionDeclarations: req.tools.map((t) => ({
              name: t.name,
              description: t.description,
              parameters: t.parameters,
            })),
          },
        ],
        toolConfig: {
          functionCallingConfig: { mode: "ANY" },
        },
        generationConfig: { temperature: 0.1 },
      }),
    });

    if (!res.ok) {
      const text = await res.text().catch(() => "");
      throw new HttpError(
        502,
        `Gemini API returned ${res.status}: ${text.slice(0, 300)}`,
        "AI_PROVIDER_ERROR"
      );
    }

    const data = (await res.json()) as {
      candidates?: Array<{
        content?: {
          parts?: Array<{
            text?: string;
            functionCall?: { name: string; args?: unknown };
          }>;
        };
      }>;
    };

    const parts = data.candidates?.[0]?.content?.parts ?? [];
    const fnPart = parts.find((p) => p.functionCall);
    if (fnPart?.functionCall) {
      return {
        toolCall: {
          name: fnPart.functionCall.name,
          args: fnPart.functionCall.args ?? {},
        },
      };
    }

    const text = parts
      .map((p) => p.text ?? "")
      .join("")
      .trim();
    return { text };
  }
}

/**
 * Local Ollama chat API adapter with tool calling.
 * Prompts and data never leave the local machine.
 */
export class OllamaAdapter implements ModelAdapter {
  public readonly provider = "ollama" as const;
  public readonly isHosted = false;

  constructor(
    private readonly baseUrl: string,
    public readonly model: string
  ) {}

  async nextStep(req: ModelTurnRequest): Promise<ModelTurnResponse> {
    const messages = [
      { role: "system", content: req.systemPrompt },
      ...req.messages.map((msg) => {
        if (msg.role === "user") {
          return { role: "user", content: msg.content };
        }
        if (msg.role === "assistant") {
          return {
            role: "assistant",
            content: msg.content ?? "",
            ...(msg.toolCall
              ? {
                  tool_calls: [
                    {
                      function: {
                        name: msg.toolCall.name,
                        arguments: msg.toolCall.args ?? {},
                      },
                    },
                  ],
                }
              : {}),
          };
        }
        return {
          role: "tool",
          name: msg.name,
          content: JSON.stringify(msg.result),
        };
      }),
    ];

    const res = await fetch(`${this.baseUrl.replace(/\/$/, "")}/api/chat`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      signal: req.signal,
      body: JSON.stringify({
        model: this.model,
        messages,
        stream: false,
        tools: req.tools.map((t) => ({
          type: "function",
          function: {
            name: t.name,
            description: t.description,
            parameters: t.parameters,
          },
        })),
      }),
    });

    if (!res.ok) {
      const text = await res.text().catch(() => "");
      throw new HttpError(
        502,
        `Ollama API returned ${res.status}: ${text.slice(0, 300)}`,
        "AI_PROVIDER_ERROR"
      );
    }

    const data = (await res.json()) as {
      message?: {
        content?: string;
        tool_calls?: Array<{
          function?: { name: string; arguments?: unknown };
        }>;
      };
    };

    const call = data.message?.tool_calls?.[0]?.function;
    if (call?.name) {
      let args = call.arguments ?? {};
      if (typeof args === "string") {
        try {
          args = JSON.parse(args);
        } catch {
          args = {};
        }
      }
      return { toolCall: { name: call.name, args } };
    }

    return { text: data.message?.content?.trim() };
  }
}

const DEFAULT_COOLDOWN_MS = 60_000;

/**
 * Gemini models commonly available on the free tier (quota is per-model/day,
 * so switching models bypasses an exhausted one). Ordered cheapest-first so
 * users on the free plan never hit a wall; each model has its own quota.
 */
export const DEFAULT_GEMINI_FREE_MODELS = [
  "gemini-2.5-flash-lite",
  "gemini-2.5-flash",
  "gemini-2.5-pro",
  "gemini-2.0-flash",
  "gemini-2.0-flash-lite",
  "gemini-1.5-flash-8b",
  "gemini-1.5-flash",
] as const;

/**
 * Small, fast, fully-free Ollama models that run on CPU/RAM without any API
 * key. Listed in AI_FALLBACKS (see .env.example) rather than hardcoded, since
 * Ollama models must actually be pulled (`ollama pull <name>`) to be usable.
 * Suggested free picks: qwen2.5:3b, phi3:mini, gemma3:1b, qwen2.5:0.5b,
 * mistral:7b-instruct.
 */

function adapterLabel(adapter: ModelAdapter): string {
  const model = (adapter as { model?: string }).model;
  return model ? `${adapter.provider}:${model}` : adapter.provider;
}

function isAbortError(err: unknown, signal?: AbortSignal): boolean {
  if (signal?.aborted) return true;
  return err instanceof Error && (err.name === "AbortError" || err.name === "TimeoutError");
}

function providerStatusOf(err: unknown): number | undefined {
  if (err instanceof Error) {
    const match = /returned (\d{3})/.exec(err.message);
    if (match) return Number.parseInt(match[1], 10);
  }
  return undefined;
}

/**
 * Ordered fallback chain: tries each adapter until one answers, so a model
 * hitting its free-tier quota (429), retiring (404), overloading (5xx), or
 * becoming unreachable (network) does not stop the user's run mid-task.
 *
 * - Sticky: the last adapter that answered is tried first on the next step.
 * - Cooldown: a failed adapter is skipped for a while (longer for 429s);
 *   a 404 model is disabled for the life of the process.
 * - Caller aborts (Stop button / run deadline) are never fallen back from.
 * - provider/isHosted reflect the currently active adapter, so PII masking
 *   turns on automatically if a run switches from local Ollama to Gemini.
 */
export class FallbackModelAdapter implements ModelAdapter {
  private preferredIndex = 0;
  private activeIndex = 0;
  private readonly cooldownUntil = new Map<number, number>();
  private readonly disabled = new Set<number>();

  constructor(
    private readonly adapters: ModelAdapter[],
    private readonly cooldownMs: number = DEFAULT_COOLDOWN_MS
  ) {
    if (adapters.length === 0) {
      throw new HttpError(500, "No AI model adapters configured.", "AI_CONFIG_ERROR");
    }
  }

  get provider(): ModelAdapter["provider"] {
    return this.adapters[this.activeIndex].provider;
  }

  get isHosted(): boolean {
    return this.adapters[this.activeIndex].isHosted;
  }

  async nextStep(req: ModelTurnRequest): Promise<ModelTurnResponse> {
    if (req.signal?.aborted) {
      throw new DOMException("Aborted", "AbortError");
    }

    const order = [
      this.preferredIndex,
      ...this.adapters.map((_, i) => i).filter((i) => i !== this.preferredIndex),
    ];

    let lastErr: unknown;
    let attempted = 0;

    for (const idx of order) {
      if (this.disabled.has(idx)) continue;
      const until = this.cooldownUntil.get(idx) ?? 0;
      if (until > Date.now()) continue;

      attempted += 1;
      try {
        const response = await this.adapters[idx].nextStep(req);
        this.preferredIndex = idx;
        this.activeIndex = idx;
        this.cooldownUntil.delete(idx);
        return response;
      } catch (err) {
        if (isAbortError(err, req.signal)) throw err;
        lastErr = err;

        const status = providerStatusOf(err);
        if (status === 404) {
          this.disabled.add(idx);
        } else {
          // Quota (429) resets slowly; other failures get a shorter breather.
          const cooldown = status === 429 ? this.cooldownMs * 5 : this.cooldownMs;
          this.cooldownUntil.set(idx, Date.now() + cooldown);
        }

        const remaining = this.adapters.filter(
          (_, i) => i !== idx && !this.disabled.has(i)
        ).length;
        console.warn(
          `[ai-fallback] ${adapterLabel(this.adapters[idx])} failed (${status ?? "network/other"}: ${
            err instanceof Error ? err.message.slice(0, 160) : "unknown"
          }) — switching to next model (${remaining} fallback${remaining === 1 ? "" : "s"} available)`
        );
      }
    }

    // Every adapter is cooling down / disabled: give the preferred one a
    // last chance rather than failing a run the user is waiting on.
    if (attempted === 0 && !this.disabled.has(this.preferredIndex)) {
      this.cooldownUntil.delete(this.preferredIndex);
      return this.adapters[this.preferredIndex].nextStep(req);
    }

    if (lastErr) throw lastErr;
    throw new HttpError(
      503,
      "All configured AI models are unavailable (quota exhausted or unreachable).",
      "AI_PROVIDER_ERROR"
    );
  }
}

function buildAdapter(
  env: AppEnv,
  ref: { provider: "gemini" | "ollama"; model: string }
): ModelAdapter | null {
  if (ref.provider === "ollama") {
    return new OllamaAdapter(env.ollamaUrl, ref.model);
  }
  const key = env.geminiApiKey.trim();
  if (!key || /^placeholder/i.test(key) || /^your[_-]/i.test(key) || key.length < 20) {
    // Skip obviously unset keys instead of burning a probe on every failure.
    return null;
  }
  return new GeminiAdapter(key, ref.model);
}

export function createModelAdapter(env: AppEnv): ModelAdapter {
  const specs: Array<{ provider: "gemini" | "ollama"; model: string }> = [
    { provider: env.aiProvider, model: env.aiModel },
    ...env.aiFallbacks,
  ];

  if (env.aiFallbacks.length === 0) {
    // No explicit fallbacks configured: fall back across the free-tier Gemini
    // models when the primary is Gemini; when local Ollama is primary, let a
    // hosted Gemini free-tier model take over if Ollama dies (real key only).
    if (env.aiProvider === "gemini") {
      for (const model of DEFAULT_GEMINI_FREE_MODELS) {
        specs.push({ provider: "gemini", model });
      }
    } else {
      for (const model of DEFAULT_GEMINI_FREE_MODELS) {
        specs.push({ provider: "gemini", model });
      }
    }
  }

  const seen = new Set<string>();
  const adapters: ModelAdapter[] = [];
  for (const spec of specs) {
    const key = `${spec.provider}:${spec.model}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const adapter = buildAdapter(env, spec);
    if (adapter) adapters.push(adapter);
  }

  if (adapters.length === 0) {
    // Preserve the original explicit configuration error for the primary.
    return new GeminiAdapter(env.geminiApiKey, env.aiModel);
  }
  if (adapters.length === 1) {
    return adapters[0];
  }
  console.log(
    `[ai-fallback] model chain: ${adapters.map(adapterLabel).join(" -> ")}`
  );
  return new FallbackModelAdapter(adapters);
}

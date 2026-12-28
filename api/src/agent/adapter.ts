import type { AppEnv } from "../lib/env";
import { HttpError } from "../lib/errors";
import type { ToolDefinition } from "./tools";

export type AgentMessage =
  | { role: "user"; content: string }
  | {
      role: "assistant";
      content?: string;
      toolCall?: {
        name: string;
        args: unknown;
        /** Gemini 3.x thought signature for this function call; must be
         *  echoed back verbatim on the next turn or the API returns 400. */
        thoughtSignature?: string;
      };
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
  toolCall?: { name: string; args: unknown; thoughtSignature?: string };
}

export type AiAdapterName = "gemini" | "ollama" | "groq" | "openrouter" | "cloudflare" | "nim" | "hf" | "muse";

export interface ModelAdapter {
  readonly provider: AiAdapterName;
  readonly isHosted: boolean;
  nextStep(req: ModelTurnRequest): Promise<ModelTurnResponse>;
}

/**
 * Per-call timeout: without it, a hanging provider stalls the whole run
 * (fetch has no default timeout). 60s per model attempt bounds the damage;
 * the fallback chain then moves on to the next model.
 */
export const MODEL_CALL_TIMEOUT_MS = 60_000;

export function withCallTimeout(signal?: AbortSignal | null): AbortSignal {
  const timeoutSignal = AbortSignal.timeout(MODEL_CALL_TIMEOUT_MS);
  return signal ? AbortSignal.any([signal, timeoutSignal]) : timeoutSignal;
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
        const parts: Array<Record<string, unknown>> = [];
        if (msg.content) parts.push({ text: msg.content });
        if (msg.toolCall) {
          const part: Record<string, unknown> = {
            functionCall: { name: msg.toolCall.name, args: msg.toolCall.args ?? {} },
          };
          // Gemini 3.x tool use requires echoing thought_signature verbatim.
          if (msg.toolCall.thoughtSignature) {
            part.thoughtSignature = msg.toolCall.thoughtSignature;
          }
          parts.push(part);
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
      signal: withCallTimeout(req.signal),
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
            thoughtSignature?: string;
            functionCall?: { name: string; args?: unknown };
          }>;
        };
      }>;
    };

    const parts = data.candidates?.[0]?.content?.parts ?? [];
    const fnPart = parts.find((p) => p.functionCall);
    if (fnPart?.functionCall) {
      // Tolerate models that serialize args (or the nested operation) as a
      // JSON string instead of an object.
      let args: unknown = fnPart.functionCall.args ?? {};
      if (typeof args === "string") {
        try { args = JSON.parse(args); } catch { /* keep raw string */ }
      }
      if (args && typeof args === "object") {
        const op = (args as Record<string, unknown>).operation;
        if (typeof op === "string") {
          try {
            (args as Record<string, unknown>).operation = JSON.parse(op);
          } catch { /* keep raw string; validation will report it */ }
        }
      }
      return {
        toolCall: {
          name: fnPart.functionCall.name,
          args,
          ...(fnPart.thoughtSignature
            ? { thoughtSignature: fnPart.thoughtSignature }
            : {}),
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
      signal: withCallTimeout(req.signal),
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

/**
 * OpenAI-compatible chat adapter base for Groq/OpenRouter/NIM/HF.
 */
abstract class OpenAiCompatAdapter implements ModelAdapter {
  public abstract readonly provider: AiAdapterName;
  public readonly isHosted = true;
  protected abstract readonly label: string;

  constructor(
    protected readonly baseUrl: string,
    protected readonly apiKey: string,
    public readonly model: string,
    protected readonly extraHeaders: Record<string, string> = {}
  ) {}

  async nextStep(req: ModelTurnRequest): Promise<ModelTurnResponse> {
    try {
      // Deterministic tool_call ids: strict OpenAI-compatible providers
      // (OpenRouter, NIM) reject tool messages without a matching
      // tool_call_id, and require arguments as a JSON string.
      let callCounter = 0;
      let lastCallId = "";
      const messages = [
        { role: "system", content: req.systemPrompt },
        ...req.messages.map((msg) => {
          if (msg.role === "user") return { role: "user", content: msg.content };
          if (msg.role === "assistant") {
            if (!msg.toolCall) {
              return { role: "assistant", content: msg.content ?? "" };
            }
            const id = `call_${callCounter++}`;
            lastCallId = id;
            return {
              role: "assistant",
              content: msg.content ?? "",
              tool_calls: [
                {
                  id,
                  type: "function",
                  function: {
                    name: msg.toolCall.name,
                    arguments: JSON.stringify(msg.toolCall.args ?? {}),
                  },
                },
              ],
            };
          }
          return {
            role: "tool",
            tool_call_id: lastCallId || `call_${callCounter++}`,
            name: msg.name,
            content: JSON.stringify(msg.result),
          };
        }),
      ];

      const res = await fetch(`${this.baseUrl.replace(/\/$/, "")}/chat/completions`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${this.apiKey}`,
          ...this.extraHeaders,
        },
        signal: withCallTimeout(req.signal),
        body: JSON.stringify({
          model: this.model,
          messages,
          ...(req.tools.length > 0
            ? {
                tools: req.tools.map((t) => ({
                  type: "function",
                  function: { name: t.name, description: t.description, parameters: t.parameters },
                })),
                tool_choice: "auto",
              }
            : {}),
          temperature: 0.1,
          stream: false,
        }),
      });

      if (!res.ok) {
        const text = await res.text().catch(() => "");
        throw new HttpError(
          502,
          `${this.label} API returned ${res.status}: ${text.slice(0, 300)}`,
          "AI_PROVIDER_ERROR"
        );
      }

      const data = (await res.json()) as {
        choices?: Array<{
          message?: { content?: string; tool_calls?: Array<{ function?: { name: string; arguments?: unknown } }> };
        }>;
      };

      const msg = data.choices?.[0]?.message;
      const call = msg?.tool_calls?.[0]?.function;
      if (call?.name) {
        let args = call.arguments ?? {};
        if (typeof args === "string") {
          try { args = JSON.parse(args); } catch { args = {}; }
        }
        return { toolCall: { name: call.name, args } };
      }
      return { text: msg?.content?.trim() };
    } catch (err) {
      if (err instanceof HttpError) throw err;
      if (isAbortError(err, req.signal)) throw err;
      throw new HttpError(
        502,
        `${this.label} network/error: ${err instanceof Error ? err.message.slice(0, 200) : "unknown error"}`,
        "AI_PROVIDER_ERROR"
      );
    }
  }
}

export class GroqAdapter extends OpenAiCompatAdapter {
  public readonly provider = "groq" as const;
  protected readonly label = "Groq";
}

export class OpenRouterAdapter extends OpenAiCompatAdapter {
  public readonly provider = "openrouter" as const;
  protected readonly label = "OpenRouter";
}

export class NimAdapter extends OpenAiCompatAdapter {
  public readonly provider = "nim" as const;
  protected readonly label = "NVIDIA NIM";
}

export class HfAdapter extends OpenAiCompatAdapter {
  public readonly provider = "hf" as const;
  protected readonly label = "Hugging Face";
}

/**
 * Muse AI adapter (OpenAI-compatible /chat/completions).
 * Base URL is configured via MUSE_URL so the LLM_ key is only sent to an
 * endpoint you explicitly configure; empty MUSE_URL skips this provider.
 */
export class MuseAdapter extends OpenAiCompatAdapter {
  public readonly provider = "muse" as const;
  protected readonly label = "Muse AI";
}

export class CloudflareAdapter implements ModelAdapter {
  public readonly provider = "cloudflare" as const;
  public readonly isHosted = true;

  constructor(
    private readonly baseUrl: string,
    private readonly accountId: string,
    private readonly apiToken: string,
    public readonly model: string
  ) {}

  async nextStep(req: ModelTurnRequest): Promise<ModelTurnResponse> {
    try {
      const messages = [
        { role: "system", content: req.systemPrompt },
        ...req.messages.map((msg) => {
          if (msg.role === "user") return { role: "user", content: msg.content };
          if (msg.role === "assistant") {
            return {
              role: "assistant",
              content: msg.content ?? "",
              ...(msg.toolCall
                ? { tool_calls: [{ function: { name: msg.toolCall.name, arguments: msg.toolCall.args ?? {} } }] }
                : {}),
            };
          }
          return { role: "tool", name: msg.name, content: JSON.stringify(msg.result) };
        }),
      ];

      const res = await fetch(`${this.baseUrl.replace(/\/$/, "")}/accounts/${this.accountId}/ai/run/${this.model}`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${this.apiToken}`,
        },
        signal: withCallTimeout(req.signal),
        body: JSON.stringify({
          messages,
          ...(req.tools.length > 0
            ? { tools: req.tools.map((t) => ({ name: t.name, description: t.description, parameters: t.parameters })) }
            : {}),
        }),
      });

      if (!res.ok) {
        const text = await res.text().catch(() => "");
        throw new HttpError(
          502,
          `Cloudflare Workers AI returned ${res.status}: ${text.slice(0, 300)}`,
          "AI_PROVIDER_ERROR"
        );
      }

      const data = (await res.json()) as {
        result?: { response?: string; tool_calls?: Array<{ name: string; arguments?: unknown }> };
      };

      const result = data.result;
      if (result?.tool_calls?.[0]) {
        return { toolCall: { name: result.tool_calls[0].name, args: result.tool_calls[0].arguments ?? {} } };
      }
      return { text: result?.response?.trim() };
    } catch (err) {
      if (err instanceof HttpError) throw err;
      if (isAbortError(err, req.signal)) throw err;
      throw new HttpError(
        502,
        `Cloudflare network/error: ${err instanceof Error ? err.message.slice(0, 200) : "unknown error"}`,
        "AI_PROVIDER_ERROR"
      );
    }
  }
}

const DEFAULT_COOLDOWN_MS = 60_000;

/**
 * Gemini models commonly available on the free tier (quota is per-model/day,
 * so switching models bypasses an exhausted one). Ordered cheapest-first so
 * users on the free plan never hit a wall; each model has its own quota.
 */
export const DEFAULT_GEMINI_FREE_MODELS = [
  "gemini-3.5-flash-lite",
  "gemini-3.5-flash",
  "gemini-3.1-flash-lite",
  "gemini-flash-latest",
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
  // Only caller/deadline aborts count. Per-call timeouts (withCallTimeout)
  // surface as TimeoutError with the caller signal NOT aborted — those are
  // ordinary provider failures and must fall through to the next model,
  // not abort the whole run.
  return signal?.aborted === true && err instanceof Error;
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
  ref: { provider: AiAdapterName; model: string }
): ModelAdapter | null {
  if (ref.provider === "ollama") {
    return new OllamaAdapter(env.ollamaUrl, ref.model);
  }
  if (ref.provider === "gemini") {
    const key = env.geminiApiKey.trim();
    if (!key || /^placeholder/i.test(key) || /^your[_-]/i.test(key) || key.length < 20) {
      // Skip obviously unset keys instead of burning a probe on every failure.
      return null;
    }
    return new GeminiAdapter(key, ref.model);
  }
  if (ref.provider === "groq") {
    const key = env.groqApiKey.trim();
    if (!key || /^placeholder/i.test(key) || key.length < 10) return null;
    return new GroqAdapter(env.groqUrl, key, ref.model);
  }
  if (ref.provider === "openrouter") {
    const key = env.openrouterApiKey.trim();
    if (!key || /^placeholder/i.test(key) || key.length < 10) return null;
    return new OpenRouterAdapter(env.openrouterUrl, key, ref.model);
  }
  if (ref.provider === "cloudflare") {
    const token = env.cloudflareApiToken.trim();
    const accountId = env.cloudflareAccountId.trim();
    if (!token || !accountId || /^placeholder/i.test(token)) return null;
    return new CloudflareAdapter(env.cloudflareUrl, accountId, token, ref.model);
  }
  if (ref.provider === "nim") {
    const key = env.nimApiKey.trim();
    if (!key || /^placeholder/i.test(key) || key.length < 10) return null;
    return new NimAdapter(env.nimUrl, key, ref.model);
  }
  if (ref.provider === "hf") {
    const key = env.hfApiToken.trim();
    if (!key || /^placeholder/i.test(key) || key.length < 10) return null;
    return new HfAdapter(env.hfUrl, key, ref.model);
  }
  if (ref.provider === "muse") {
    const url = env.museUrl.trim();
    const key = env.museApiKey.trim();
    if (!url || !key || /^placeholder/i.test(key) || /^your[_-]/i.test(key)) return null;
    // Some Muse/AIPI gateways expect X-API-Key, others Bearer; send both.
    return new MuseAdapter(url, key, ref.model, { "X-API-Key": key });
  }
  return null;
}

/**
 * Models retired by their providers (404/410 for everyone, verified against
 * the live APIs). Filtered out of any configured chain so a stale
 * AI_MODEL/AI_FALLBACKS env can never resurrect a dead chain; the verified
 * defaults appended below then take over.
 */
const DEAD_MODEL_SPECS = new Set([
  "gemini:gemini-2.5-flash-lite",
  "gemini:gemini-2.5-flash",
  "gemini:gemini-2.0-flash",
  "gemini:gemini-2.0-flash-lite",
  "openrouter:google/gemma-3-27b-it:free",
  "openrouter:meta-llama/llama-3.3-70b-instruct:free",
  "openrouter:deepseek/deepseek-r1:free",
  "nim:meta/llama-3.1-70b-instruct",
  "nim:meta/llama-3.3-70b-instruct",
  "cloudflare:@cf/meta/llama-3.1-8b-instruct-fast",
  "hf:Qwen/Qwen2.5-72B-Instruct",
  // Rejects our (valid) nested tool schema with 400s — incompatible with our
  // function declarations, unlike the stable 3.x flash models.
  "gemini:gemini-3-flash-preview",
]);

/** Cross-provider fallbacks verified live against the hosted APIs. Always
 *  appended (deduped) so runs survive stale env chains and per-model quota. */
const VERIFIED_DEFAULT_FALLBACKS: Array<{ provider: AiAdapterName; model: string }> = [
  { provider: "gemini", model: "gemini-3.5-flash" },
  { provider: "openrouter", model: "liquid/lfm-3-1.7b:free" },
  { provider: "openrouter", model: "nvidia/nemotron-3.5-lightning:free" },
  { provider: "nim", model: "qwen/qwen4-35b-a3b" },
  { provider: "nim", model: "nvidia/nemotron-3.5-lightning-30b-a3b" },
];

export function createModelAdapter(env: AppEnv): ModelAdapter {
  const isDead = (s: { provider: string; model: string }) =>
    DEAD_MODEL_SPECS.has(`${s.provider}:${s.model}`);
  const specs: Array<{ provider: AiAdapterName; model: string }> = [
    { provider: env.aiProvider, model: env.aiModel },
    ...env.aiFallbacks,
  ].filter((s) => !isDead(s));

  // Always append the verified hosted fallbacks (incl. the free Gemini tier
  // when no explicit fallbacks are configured): a stale env chain can then
  // never leave a run with only retired/unreachable models.
  for (const model of DEFAULT_GEMINI_FREE_MODELS) {
    specs.push({ provider: "gemini", model });
  }
  specs.push(...VERIFIED_DEFAULT_FALLBACKS);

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
    // No valid adapter could be built (missing/placeholder keys). Fail fast
    // with a clear AI_CONFIG_ERROR instead of a misleading Gemini error.
    throw new HttpError(
      500,
      "No AI model adapter could be created. Check that API keys are set (or remove the corresponding fallback entries).",
      "AI_CONFIG_ERROR"
    );
  }
  if (adapters.length === 1) {
    return adapters[0];
  }
  console.log(
    `[ai-fallback] model chain: ${adapters.map(adapterLabel).join(" -> ")}`
  );
  return new FallbackModelAdapter(adapters);
}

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
    private readonly model: string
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
    private readonly model: string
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

export function createModelAdapter(env: AppEnv): ModelAdapter {
  if (env.aiProvider === "ollama") {
    return new OllamaAdapter(env.ollamaUrl, env.aiModel);
  }
  return new GeminiAdapter(env.geminiApiKey, env.aiModel);
}

import path from "node:path";
import dotenv from "dotenv";

// Load api/.env first if present, then root .env (without overriding existing env vars)
dotenv.config({ path: path.resolve(process.cwd(), ".env") });
dotenv.config({ path: path.resolve(process.cwd(), "..", ".env") });

export interface AiModelRef {
  provider: "gemini" | "ollama";
  model: string;
}

export interface AppEnv {
  port: number;
  corsOrigin: string;
  supabaseUrl: string;
  supabaseAnonKey: string;
  supabaseServiceRoleKey: string;
  supabaseStorageBucket: string;
  maxFileSizeBytes: number;
  maxRows: number;
  rateLimitPerMinute: number;
  aiProvider: "gemini" | "ollama";
  aiModel: string;
  /** Extra ordered fallbacks tried when the primary model fails (quota, 5xx, network...). */
  aiFallbacks: AiModelRef[];
  agentRunTimeoutMs: number;
  geminiApiKey: string;
  ollamaUrl: string;
  /** e.g. redis://redis:6379/0 — enables the queued multi-instance mode. Empty = in-process local mode. */
  redisUrl: string;
  workerConcurrency: number;
}

/** Parse AI_FALLBACKS like "gemini:gemini-2.5-flash-lite,ollama:qwen2.5:3b" (split on first colon; model names may contain colons). */
export function parseAiFallbacks(value: string | undefined): AiModelRef[] {
  if (!value) return [];
  const refs: AiModelRef[] = [];
  for (const entry of value.split(",")) {
    const trimmed = entry.trim();
    const sep = trimmed.indexOf(":");
    if (sep <= 0) continue;
    const provider = trimmed.slice(0, sep).toLowerCase();
    const model = trimmed.slice(sep + 1).trim();
    if ((provider === "gemini" || provider === "ollama") && model) {
      refs.push({ provider, model });
    }
  }
  return refs;
}

function parsePositiveInt(value: string | undefined, fallback: number): number {
  const parsed = Number.parseInt(value ?? "", 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

export function loadEnv(): AppEnv {
  const maxFileSizeMb = parsePositiveInt(process.env.MAX_FILE_SIZE_MB, 10);
  const aiProvider = process.env.AI_PROVIDER === "ollama" ? "ollama" : "gemini";

  return {
    port: parsePositiveInt(process.env.PORT, 4000),
    corsOrigin: process.env.CORS_ORIGIN || "http://localhost:3000",
    supabaseUrl: process.env.SUPABASE_URL || "",
    supabaseAnonKey: process.env.SUPABASE_ANON_KEY || "",
    supabaseServiceRoleKey: process.env.SUPABASE_SERVICE_ROLE_KEY || "",
    supabaseStorageBucket: process.env.SUPABASE_STORAGE_BUCKET || "sheetagent-files",
    maxFileSizeBytes: maxFileSizeMb * 1024 * 1024,
    maxRows: parsePositiveInt(process.env.MAX_ROWS, 50_000),
    rateLimitPerMinute: parsePositiveInt(process.env.RATE_LIMIT_PER_MINUTE, 60),
    aiProvider,
    aiModel: process.env.AI_MODEL || "gemini-3.5-flash-lite",
    aiFallbacks: parseAiFallbacks(process.env.AI_FALLBACKS),
    geminiApiKey: process.env.GEMINI_API_KEY || "",
    ollamaUrl: process.env.OLLAMA_URL || "http://localhost:11434",
    // Agent run deadline. 90s suits hosted models; slow local Ollama models
    // need more time (set AGENT_RUN_TIMEOUT_MS=600000 for local CPU inference).
    agentRunTimeoutMs: parsePositiveInt(process.env.AGENT_RUN_TIMEOUT_MS, 90_000),
    redisUrl: process.env.REDIS_URL || "",
    workerConcurrency: parsePositiveInt(process.env.WORKER_CONCURRENCY, 2),
  };
}

import path from "node:path";
import dotenv from "dotenv";

dotenv.config({ path: path.resolve(process.cwd(), ".env") });
dotenv.config({ path: path.resolve(process.cwd(), "..", ".env") });

export type AiProvider =
  | "gemini"
  | "ollama"
  | "groq"
  | "openrouter"
  | "cloudflare"
  | "nim"
  | "hf"
  | "muse";

export interface AiModelRef {
  provider: AiProvider;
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
  aiProvider: AiProvider;
  aiModel: string;
  /** Extra ordered fallbacks tried when the primary model fails (quota, 5xx, network...). */
  aiFallbacks: AiModelRef[];
  agentRunTimeoutMs: number;
  geminiApiKey: string;
  ollamaUrl: string;
  groqUrl: string;
  groqApiKey: string;
  openrouterUrl: string;
  openrouterApiKey: string;
  cloudflareUrl: string;
  cloudflareApiToken: string;
  cloudflareAccountId: string;
  nimUrl: string;
  nimApiKey: string;
  hfUrl: string;
  hfApiToken: string;
  museUrl: string;
  museApiKey: string;
  /** e.g. redis://redis:6379/0 — enables the queued multi-instance mode. Empty = in-process local mode. */
  redisUrl: string;
  workerConcurrency: number;
  /** "cloudrun-job" = enqueue triggers a per-task Cloud Run Job execution (serverless workers). */
  workerMode: string;
  /** Full Cloud Run Job resource name: projects/<p>/locations/<l>/jobs/<j>. */
  cloudRunJobName: string;
  gcpProjectId: string;
  /** Single-instance hosts (e.g. Render free): run agent tasks in-process
   *  but return immediately (202 + polling) instead of blocking the POST. */
  localRunnerAsync: boolean;
}

/** Parse AI_FALLBACKS like "gemini:gemini-2.5-flash-lite,ollama:qwen2.5:3b" (split on first colon; model names may contain colons). */
export function parseAiFallbacks(value: string | undefined): AiModelRef[] {
  if (!value) return [];
  const refs: AiModelRef[] = [];
  const knownProviders: AiProvider[] = [
    "gemini",
    "ollama",
    "groq",
    "openrouter",
    "cloudflare",
    "nim",
    "hf",
    "muse",
  ];
  for (const entry of value.split(",")) {
    const trimmed = entry.trim();
    const sep = trimmed.indexOf(":");
    if (sep <= 0) continue;
    const provider = trimmed.slice(0, sep).toLowerCase() as AiProvider;
    const model = trimmed.slice(sep + 1).trim();
    if (knownProviders.includes(provider) && model) {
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
    aiProvider: process.env.AI_PROVIDER as AiProvider,
    aiModel: process.env.AI_MODEL || "gemini-3.5-flash-lite",
    aiFallbacks: parseAiFallbacks(process.env.AI_FALLBACKS),
    agentRunTimeoutMs: parsePositiveInt(process.env.AGENT_RUN_TIMEOUT_MS, 90_000),
    geminiApiKey: process.env.GEMINI_API_KEY || "",
    ollamaUrl: process.env.OLLAMA_URL || "http://localhost:11434",
    groqUrl: process.env.GROQ_URL || "https://api.groq.com/openai/v1",
    groqApiKey: process.env.GROQ_API_KEY || "",
    openrouterUrl: process.env.OPENROUTER_URL || "https://openrouter.ai/api/v1",
    openrouterApiKey: process.env.OPENROUTER_API_KEY || "",
    cloudflareUrl: process.env.CLOUDFLARE_URL || "https://api.cloudflare.com/client/v4",
    cloudflareApiToken: process.env.CLOUDFLARE_API_TOKEN || "",
    cloudflareAccountId: process.env.CLOUDFLARE_ACCOUNT_ID || "",
    nimUrl: process.env.NIM_URL || "https://integrate.api.nvidia.com/v1",
    nimApiKey: process.env.NIM_API_KEY || "",
    hfUrl: process.env.HF_URL || "https://router.huggingface.co/v1",
    hfApiToken: process.env.HF_API_TOKEN || "",
    museUrl: process.env.MUSE_URL || "",
    museApiKey: process.env.MUSE_API_KEY || "",
    redisUrl: process.env.REDIS_URL || "",
    workerConcurrency: parsePositiveInt(process.env.WORKER_CONCURRENCY, 2),
    localRunnerAsync: process.env.LOCAL_RUNNER_ASYNC === "true",
    workerMode: process.env.WORKER_MODE || "",
    cloudRunJobName: process.env.CLOUD_RUN_JOB_NAME || "",
    gcpProjectId: process.env.GCP_PROJECT_ID || "",
  };
}
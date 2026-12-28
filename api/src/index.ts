import { createApp } from "./app";
import { loadEnv } from "./lib/env";
import { createSupabaseDataStore } from "./lib/supabase";

const env = loadEnv();
const store = createSupabaseDataStore(env);
const app = createApp({ store, env });

const server = app.listen(env.port, () => {
  console.log(`SheetKrova API listening on http://localhost:${env.port}`);
});

// Task routes run the agent loop inline, so a request can legitimately last
// as long as the run deadline. Node's default 300s request timeout would
// otherwise destroy slow local-model (Ollama) requests mid-run.
server.requestTimeout = env.agentRunTimeoutMs + 60_000;
server.headersTimeout = env.agentRunTimeoutMs + 60_000;

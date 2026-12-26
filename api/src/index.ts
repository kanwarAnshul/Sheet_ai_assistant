import { createApp } from "./app";
import { loadEnv } from "./lib/env";
import { createSupabaseDataStore } from "./lib/supabase";

const env = loadEnv();
const store = createSupabaseDataStore(env);
const app = createApp({ store, env });

app.listen(env.port, () => {
  console.log(`SheetAgent API listening on http://localhost:${env.port}`);
});

# SheetKrova

Internal web app where an AI agent edits spreadsheets from plain-language requests using only structured, Zod-validated operations. Every change is staged for human review before saving a new version, and originals are never overwritten.

## Structure

- `web/` — Next.js (App Router), React, TypeScript, Tailwind CSS, TanStack Table
- `api/` — Node.js, Express, TypeScript, ExcelJS, Papa Parse, Playwright (PDF), Server-Sent Events
- `shared/` — Shared Zod schemas and TypeScript types
- `supabase/` — Postgres schema + RLS policies (`migrations/001_init.sql`) and example admin seed
- `docker-compose.yml` — Runs `web` and `api` together

## Architecture (scaled, free-tier)

```
browser ─▶ gateway (nginx, least-conn LB) ─▶ web ×N (stateless Next.js)
                                          └▶ api ×N (stateless Express)
worker ×N (agent execution) ◀── Redis/BullMQ queue ── api
Redis: queue, task snapshots, abort flags, SSE pub/sub, shared rate limits
Supabase (free): Postgres + Auth + Storage      AI: Gemini free tier and/or local Ollama (+ model fallback chain)
```

- **Stateless API replicas**: any instance can serve any request; task state snapshots, SSE events, abort flags, and rate limits live in Redis, file/task data in Supabase. Scale with `docker compose up --build --scale api=3 --scale worker=2`.
- **Async agent runs**: `POST /tasks` enqueues to BullMQ and returns `202`; workers execute with retries + a dead-letter queue, publish SSE events, and persist snapshots after every step (so `ask_user` replies, diff, and apply work from any instance). The web UI polls until the run settles.
- **Local dev unchanged**: without `REDIS_URL`, everything runs in-process (single API process, synchronous tasks) — `npm run dev:api` / `dev:web`.
- **Docker**: `docker compose up --build` → app at `http://localhost:8080` (gateway), images run as non-root with healthchecks. Ollama mode reaches your host Ollama via `host.docker.internal`.
- **CI**: `.github/workflows/ci.yml` runs typecheck, tests, build, and Docker image builds on every push/PR (free on GitHub-hosted runners).
- **CD**: `.github/workflows/cd.yml` publishes the API and web images to GitHub Container Registry (`ghcr.io/<owner>/Sheet_ai_assistant-api`, `ghcr.io/<owner>/Sheet_ai_assistant-web`) on push to `main`. Set the `NEXT_PUBLIC_*` values as repo variables to bake them into the web image.
- **Free-tier ceilings (honest limits)**: Supabase free pauses idle projects and caps DB/egress; Gemini free quota is per-model/day (the fallback chain absorbs this); a single host's CPU/RAM bounds Ollama concurrency (`WORKER_CONCURRENCY`). Scaling beyond one host means moving the same images to any free/cheap container host — no code changes needed.

## Security & Guardrails

- **No AI-written code**: the agent may only call `inspect_sheet`, `sample_values`, `run_operation`, `validate`, `ask_user`, and `finish`.
- **Allowed operations only**: `dedupe`, `clean`, `filter`, `sort`, `rename`, `reorder`, `drop`, `split`, `merge`, `fill`, `add_formula`, `lookup`, `group_summary`, `create_sheet`.
- **Limits**: max 8 tool steps per run, max 2 retries per failed step, 90 s default run timeout (`AGENT_RUN_TIMEOUT_MS` — raise it for slow local Ollama models), and Stop button.
- **Model fallback**: if the primary model fails (free-tier quota 429, retired model 404, provider 5xx, or unreachable), the run automatically switches to the next configured model mid-task — sticky per run, with cooldowns so dead models aren't re-probed. Configure the ordered chain with `AI_FALLBACKS=gemini:<model>,ollama:<model>`; unset means built-in Gemini free-tier models (plus a Gemini fallback when a key is set and the primary is Ollama). User Stop/deadline aborts never trigger fallback.
- **Human approval**: originals are never overwritten; changes save as a new version only after `POST /tasks/:id/apply`.
- **Auth & ownership**: every API endpoint verifies the Supabase JWT, `profiles` membership, and file/task/workflow ownership. Admin routes require `role = 'admin'`. Self-service sign-up at `/signup` (`POST /auth/signup`, rate-limited) creates a confirmed user with a `member` profile via the server-side admin API, so Supabase dashboard public signups stay disabled.
- **Prompt & export safety**: cell contents are treated as data (never instructions); personal values are masked before reaching hosted models (Gemini); `.xlsm`/macro uploads are rejected; CSV/XLSX exports neutralize formula injection; PDF HTML is escaped.
- **Secrets**: `SUPABASE_SERVICE_ROLE_KEY` and `GEMINI_API_KEY` stay strictly on the server. Commit `.env.example`, never `.env`.

## 1. Supabase Setup

1. Create a free project in Supabase.
2. Under **Authentication → Sign In / Providers**, turn **off** "Allow new users to sign up" (the app's own `/signup` page creates accounts server-side instead).
3. Open **SQL Editor**, paste and run `supabase/migrations/001_init.sql`.
4. Under **Authentication → Users → Add user**, create your first admin account (email + password) and copy its UUID.
5. Paste `supabase/seed.example.sql` in **SQL Editor**, replace the placeholder UUID, and run it to grant `role = 'admin'`.

## 2. Environment Variables

Copy `.env.example` to `.env` at the repo root (server variables) and create `web/.env.local` with **public** variables only:

```env
# web/.env.local
NEXT_PUBLIC_SUPABASE_URL=https://YOUR_PROJECT_REF.supabase.co
NEXT_PUBLIC_SUPABASE_ANON_KEY=YOUR_SUPABASE_ANON_KEY
NEXT_PUBLIC_API_URL=http://localhost:4000
```

Choose your AI provider in `.env`:

- **Gemini** (use with dummy data on free tier):
  ```env
  AI_PROVIDER=gemini
  AI_MODEL=gemini-3.5-flash-lite
  GEMINI_API_KEY=your_key_here
  ```
- **Ollama** (local, data stays on your machine):
  ```env
  AI_PROVIDER=ollama
  AI_MODEL=qwen2.5:7b
  OLLAMA_URL=http://localhost:11434
  ```

## 3. Local Development

```bash
npm install
npx playwright install chromium   # required once for live PDF export
npm run build --workspace=@sheetagent/shared
npm run dev:api
npm run dev:web
```

Open `http://localhost:3000`.

## 4. Docker Deployment

```bash
docker compose up --build
```

Serve behind HTTPS on your office network and keep regular backups of your Supabase database and storage bucket.

## 5. Testing

All tests use **dummy data only** and require no live Supabase or AI credentials:

```bash
npm test
```

Suites included in `api/src/__tests__/`:
- `phase1.test.ts` — auth, uninvited rejection, CSV/XLSX upload, preview pagination, ownership, macro/size/row limits
- `operations.test.ts` — unit tests for all 14 operations, blanks, odd dates, immutability, safe formula evaluation
- `phase2-api.test.ts` — XLSX formula round-trip, CSV injection & PDF XSS escaping, versions, restore, export
- `agent.test.ts` — PII masking, full cleaning run, `ask_user` pause/resume, `apply`/`reject`, 8-step & 2-retry limits, abort
- `phase4.test.ts` — SSE stream, diff counts, workflow save/rerun/missing columns, admin role enforcement
- `security.test.ts` — cross-user isolation, rate limiting, prompt-injection tool block, path traversal, macro rejection
- `agent-30-tasks.test.ts` — 30 realistic office spreadsheet benchmark tasks

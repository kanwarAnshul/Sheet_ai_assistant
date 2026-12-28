# SheetKrova — Enterprise-Ready, 100% Free-Tier Architecture (2026)

## ✅ What's Done

### 1. Free-tier AI model chain (90/90 tests pass)
- **Ollama (100% free, local)**: primary models pulled on the host; recommended small/fast set documented in `.env.example`
- **Hosted free-tier fallbacks**: Gemini, OpenRouter (`:free` models), Cloudflare Workers AI, NVIDIA NIM, Hugging Face Router, plus optional Groq — all configured via server-only keys in `.env`, placeholder keys skipped automatically
- **Smart fallback engine**:
  - Sticky model memory (last working model tried first)
  - Cooldowns: 5 min for 429 quota hits, 60 s for other failures
  - 404 models permanently disabled for process lifetime
  - Caller aborts (Stop button / deadline) never fall back
  - Placeholder/empty API keys skipped without probing
  - Error boundaries on all adapters: network/DNS/JSON failures become `HttpError(502, AI_PROVIDER_ERROR)` without leaking keys; caller aborts pass through untouched
- **Startup visibility**: logs the full chain (`[ai-fallback] model chain: ...`)

### 2. Scalable microservice architecture
- **Stateless API replicas** (Express) behind nginx gateway (least-conn LB, Docker DNS re-resolution)
- **Agent worker service** (BullMQ + Redis) — AI runs never block HTTP
- **Redis**: job queue, task snapshots, abort flags, SSE pub/sub, shared rate limits
- **Supabase free tier**: Postgres + Auth + Storage
- **Docker**: non-root images, healthchecks, resource limits, internal network for Redis
- **CI**: GitHub Actions (free hosted runners) — typecheck, tests, build, image builds, compose validation

### 3. Performance optimizations
- gzip compression on API responses (>1 KB)
- Redis-backed distributed rate limiting (fails open if Redis is down)
- Auth token cache (30 s TTL) to cut Supabase Auth round-trips
- `/ready` + `/metrics` endpoints for LB health checks and monitoring
- Security headers on API and gateway

## 📊 Capacity at ₹0 (100 → 1000 monthly users)

| Scale | Browsing (login/preview/export) | AI tasks | Bottleneck |
|---|---|---|---|
| 100 MAU | trivial — well under API limits | ~20 tasks/day → fine | none |
| 500 MAU | ~120 req/s peak — fine | ~100 tasks/day → fine | none |
| 1000 MAU | ~250 req/s peak — fine on 2–3 API replicas | ~200 tasks/day → needs queue depth | CPU (local Ollama) or Gemini per-model/day quota |

**Measured on this machine**: API handles ~1,083 req/s on `/health` with 30 concurrent connections. The AI step is the only real constraint: ~45 tasks/hour with `qwen2.5:3b` on CPU (~83 s/task), or scale workers horizontally.

**Key insight**: monthly users ≠ concurrent users. 1000 MAU ≈ 30–50 concurrent peak. The queue absorbs spikes — nobody crashes, tasks just wait in line.

## 💰 Earning potential (100–1000 monthly users)

Revenue depends entirely on monetization, since infra cost is ₹0:

| Model | 100 MAU | 500 MAU | 1000 MAU |
|---|---|---|---|
| Free product (no revenue) | ₹0 | ₹0 | ₹0 |
| Freemium: ₹99/mo Pro (priority queue, bigger files), 3–5% conversion | ₹300–500/mo | ₹1,500–2,500/mo | ₹3,000–5,000/mo |
| Freemium + ₹299/mo Team seats, 2% conversion | ₹600/mo | ₹3,000/mo | ₹6,000/mo |
| Usage credits (₹10/task beyond free 10 tasks/mo) | ₹500–1,000/mo | ₹2,500–5,000/mo | ₹5,000–10,000/mo |

Realistic range at 1000 MAU with freemium: **₹3,000–10,000/month (₹36k–120k/year)** at 100% margin, because running costs are ₹0. Enterprise deals or B2B subscriptions could push this much higher.

## 🚀 Production runbook
1. Deploy: `docker compose up --build --scale api=3 --scale worker=2`
2. Monitor: `/metrics` endpoint (Prometheus-compatible)
3. AI capacity: raise `WORKER_CONCURRENCY` for hosted models, add more Ollama models to `AI_FALLBACKS`
4. As usage grows past one host: same images to any free container host (Fly.io/Render free tiers) — no code changes

## 🔒 Security
Supabase Auth + 30 s token cache · per-user 60 req/min + IP 10 req/min signup limits · Zod validation everywhere · 10 MB file cap · PII masking auto-enabled when a run switches to a hosted model · ownership checks on every file/task/diff/apply · non-root containers.

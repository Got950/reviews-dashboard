# Azzurro Review Insights — Project Report

Guest-review analytics dashboard for **four Azzurro Hotels** properties on Booking.com.

This document is the full project report: what it does, how it is built, how data flows, and exactly how to run it.

---

## 1. Executive summary

| Item | Detail |
|------|--------|
| Product | Portfolio review KPIs, **week-over-week rating**, trends, aspect themes, property comparison, searchable explorer, evidence-backed insights |
| Stack | Next.js 15 · TypeScript · Tailwind v4 · PostgreSQL (`pg`) · Recharts · TanStack Query · Zod · Vitest · pnpm |
| Default data mode | **DEMO — manually scraped** (~5,958 reviews / 4 hotels), clearly labelled in the UI |
| Live data mode | Optional Booking.com **Connectivity Guest Review API** (off until authorised credentials are set) |
| Persistence | PostgreSQL only (no Supabase, no JSON-file app database) |
| Ops topics | Cleanliness, check-in, staff, noise, facilities, location, room condition, value (+ food / Wi‑Fi) |
| Out of scope | Booking engine, CRM, staff rostering, Google/TripAdvisor substitutes, Hostaway, runtime page-scraping in the dashboard |

The running dashboard never silently mixes DEMO and LIVE rows. Mode is stored in Postgres (`app_meta.data_source`). Sync failures after LIVE activation keep genuine data and surface a connection error — they do **not** fall back to demo.

---

## 2. Prerequisites

Install before first run:

| Tool | Version / notes |
|------|-----------------|
| Node.js | 20+ recommended |
| pnpm | `10.15.1` (see `packageManager` in `package.json`) — enable with `corepack enable` |
| Docker Desktop | For local Postgres via `docker compose` |
| Git | Optional |
| Python 3 + Playwright | **Only** if you want to re-run `scraper_reviews.py` (not required to use the app) |

Optional:

- An OpenAI / OpenRouter / Groq API key for AI-written insight summaries (deterministic insights always work without a key)
- Booking.com Connectivity credentials for LIVE sync

---

## 3. Quick start (marker / first run)

### Option A — one-click on Windows (recommended)

**Prerequisites:** Docker Desktop running + Node.js 20+ installed.

1. Open the project folder (`azzurro-review-insights`).
2. Double-click **`setup-and-run.bat`**  
   (or run it from a terminal in that folder).

The script will:

1. Check Node / pnpm / Docker  
2. Create `.env.local` from `.env.example` (if missing) and set `DATABASE_URL`  
3. `docker compose up -d` and wait for Postgres  
4. `pnpm install`  
5. `pnpm db:setup` (migrate + seed ~6k DEMO reviews)  
6. Open **http://localhost:3000/overview** and start `pnpm dev`

Stop the server with **Ctrl+C** in that window.

### Option B — manual commands

These steps are enough to see **everything** in DEMO mode.

```bash
# 1) From the project root (or submission/azzurro-review-insights)
docker compose up -d

# 2) Install dependencies
pnpm install

# 3) Environment
cp .env.example .env.local
```

Edit `.env.local` so Postgres matches Docker Compose:

```env
DATABASE_URL=postgresql://azzurro:azzurro@localhost:5432/azzurro_reviews
```

```bash
# 4) Schema + seed DEMO corpus (~6k reviews)
pnpm db:setup

# 5) Start the app
pnpm dev
```

Open **http://localhost:3000** → redirects to **`/overview`**.

You should see:

- Dark console-style shell (top bar + sidebar)
- DEMO banner (`DEMO — manually scraped`)
- Portfolio KPIs plus **this week vs previous week** rating
- Monthly rating / sentiment trends, aspect themes, property cards
- Sync / import panels on Overview
- Working Comparison, Explorer, and Insights pages (including “% of negative reviews mentioned …” themes)

### Stop / reset

```bash
# Stop app: Ctrl+C in the terminal running pnpm dev
docker compose down          # stop Postgres (keeps volume)
docker compose down -v       # stop Postgres AND wipe database volume
pnpm db:setup                # recreate schema + reseed DEMO after a wipe
```

---

## 4. What you will see (product walkthrough)

| Route | What it shows |
|-------|----------------|
| `/` | Redirect → `/overview` |
| `/overview` | Portfolio KPIs, **week-over-week rating**, official Booking scores (when available), rating/sentiment trends, property snapshot, aspect themes, sync status, CSV/JSON import |
| `/comparison` | Side-by-side property cards, volume/rating charts, aspect strengths table |
| `/explorer` | Searchable / filterable review table, pagination, detail dialog, optional reply panel |
| `/insights` | Deterministic insights (incl. “% of negative reviews this week mentioned …”), aspect evidence, optional AI summary |
| `/dashboard` | Legacy redirect → `/overview` |

### Shared filters

Property, date from/to, sentiment, min rating, aspect, and (on Explorer) free-text search. Filters combine with **AND**.

### UI shell

- Vast-style dark console tokens (`src/styles/tokens.css`)
- Top bar (50px) + sidebar (204px ≥1360px, drawer below)
- Theme toggle (light/dark, persisted)
- Dense cards, hairline borders, Recharts charts

---

## 5. System architecture

```
┌─────────────────────────────────────────────────────────────────┐
│ Browser (React 19 + TanStack Query)                             │
│  AppNav shell · DashboardShell · FilterBar · Charts · Explorer  │
└───────────────────────────────┬─────────────────────────────────┘
                                │ HTTP JSON
┌───────────────────────────────▼─────────────────────────────────┐
│ Next.js 15 App Router (server)                                  │
│  /api/analytics  /api/reviews  /api/insights/generate           │
│  /api/booking-sync/*  /api/booking-scores  /api/data-source     │
│  /api/reviews/import  /api/reviews/reset-demo  /api/reviews/:id │
└───────┬───────────────────────────────┬─────────────────────────┘
        │ pg (parameterized SQL)        │ optional HTTPS
┌───────▼──────────┐          ┌─────────▼─────────────────────────┐
│ PostgreSQL 16    │          │ Booking.com Connectivity API      │
│ reviews, aspects │          │ (LIVE only; disabled by default)  │
│ sentiment, meta  │          └───────────────────────────────────┘
└──────────────────┘
        ▲
        │ seed / ingest
┌───────┴────────────────────────────────────────────────────────┐
│ Offline DEMO pipeline                                            │
│ scraper_reviews.py → booking_output/ → demo-booking-reviews.json │
│ → pnpm db:seed                                                   │
└──────────────────────────────────────────────────────────────────┘
```

### Design principles

1. **Single analytics authority** — all KPIs / aspect maths live in `src/lib/analytics/compute.ts` (UI does not redefine metrics).
2. **Server-only secrets** — `DATABASE_URL`, AI keys, Booking credentials never use `NEXT_PUBLIC_*`.
3. **DEMO / LIVE separation** — queries filter on `is_demo`; missing LIVE properties are not backfilled with demo rows.
4. **No fabricated Booking statistics** — DEMO is labelled; LIVE uses authorised APIs or caller-supplied imports.
5. **Framework lock** — Next.js + TypeScript + Tailwind + pnpm + Postgres/`pg` (no framework swap).

---

## 6. Repository layout

```
.
├── README.md                 ← this report
├── package.json              ← scripts + dependencies
├── pnpm-lock.yaml
├── .env.example              ← documented env template (copy to .env.local)
├── docker-compose.yml        ← Postgres 16 (+ optional sync worker profile)
├── Dockerfile                ← app + worker images
├── scraper_reviews.py        ← offline Playwright collector (DEMO corpus only)
├── booking_output/           ← per-hotel dumps from the collector
│   ├── azzurro_potts_point/
│   ├── azzurro_central_sydney/
│   ├── azzurro_darling_harbour/
│   └── olympic_hotel_paddington/
├── db/migrations/            ← SQL migrations (applied in order)
├── scripts/
│   ├── db-migrate.mjs
│   ├── db-seed-demo.ts
│   ├── ingest-booking-output.ts
│   ├── normalize-provided-reviews.mjs
│   ├── booking-sync-worker.ts
│   └── load-env.mjs
├── public/                   ← static assets (favicon)
└── src/
    ├── app/                  ← App Router pages + API routes
    ├── components/
    │   ├── dashboard/        ← KPI, WeekOverWeekPanel, charts, explorer, sync, import, …
    │   └── site/             ← AppNav, ThemeToggle
    ├── data/
    │   ├── properties.ts
    │   └── demo-booking-reviews.json
    ├── hooks/                ← client data hooks
    ├── lib/
    │   ├── analytics/        ← compute.ts (authoritative metrics, incl. WoW)
    │   ├── analysis/         ← sentiment + aspect tagging (v1.1.0)
    │   ├── aspects/          ← taxonomy (incl. noise + room condition)
    │   ├── booking-sync/     ← Connectivity client + sync orchestration
    │   ├── data/             ← import parse, data-source mode
    │   ├── db/               ← Postgres access (server-only)
    │   ├── insights/         ← deterministic + AI summaries
    │   ├── types/
    │   ├── ui/               ← chart theme helpers
    │   └── validation/
    └── styles/tokens.css     ← console design tokens
```

---

## 7. Properties in scope

| Property ID | Display name | Booking.com page |
|-------------|--------------|------------------|
| `azzurro-potts-point` | Azzurro Potts Point | https://www.booking.com/hotel/au/venus-potts-point-sydney.html |
| `azzurro-central-sydney` | Azzurro Central Sydney | https://www.booking.com/hotel/au/venus-surry-hills.html |
| `azzurro-darling-harbour` | Azzurro Darling Harbour | https://www.booking.com/hotel/au/chateau-de-venus.html |
| `azzurro-olympic-paddington` | Olympic Hotel Paddington | https://www.booking.com/hotel/au/olympic-paddington.html |

Runtime source of truth: Postgres `properties` table (seeded by `db/migrations/002_seed_properties.sql`).  
App constants: `src/data/properties.ts`. Collector hotel map: `HOTELS` in `scraper_reviews.py`.

---

## 8. Data model & modes

### 8.1 PostgreSQL tables

| Table | Role |
|-------|------|
| `properties` | Four hotels |
| `reviews` | Guest reviews (`is_demo`, pros/cons, rating /10, …) |
| `sentiment_analyses` | Per-review sentiment label/score |
| `aspect_analyses` | Per-review aspect mentions |
| `ai_insights` | Cached insight payloads |
| `app_meta` | Includes `data_source` mode (`demo` / `live`) |
| `booking_sync_runs` / `booking_sync_cursors` | LIVE sync bookkeeping |
| `booking_property_scores` | Official Booking.com scores |
| `booking_review_replies` | Property replies |
| `schema_migrations` | Migration ledger |

Migrations: `db/migrations/001_*.sql` … `006_*.sql`, applied by `pnpm db:migrate`.

### 8.2 Data sources

| Source | Provenance | UI label |
|--------|------------|----------|
| `booking_output/` → `src/data/demo-booking-reviews.json` → seed | Collected offline with `scraper_reviews.py` | `DEMO — manually scraped` |
| Connectivity Guest Review API | Authorised LIVE collection | `LIVE DATA` |
| CSV/JSON import (`Overview` or `POST /api/reviews/import`) | Caller-supplied authorised export | Activates `LIVE DATA` |

### 8.3 Offline DEMO collection (optional to re-run)

`scraper_reviews.py` is **not** part of the live dashboard runtime. It was used once (and can be re-run) to build an evidence-backed DEMO corpus:

1. Playwright opens each hotel’s Booking.com reviews surface
2. Pulls the full review set (not a tiny sample)
3. Writes structured JSON/CSV under `booking_output/<hotel>/`
4. `pnpm corpus:ingest-booking` rebuilds `demo-booking-reviews.json` and reseeds Postgres

```bash
# Optional refresh — Python 3.10+ and Playwright required
python -m pip install playwright
python -m playwright install chromium
python scraper_reviews.py
pnpm corpus:ingest-booking
```

Booking.com may present a WAF/challenge page; the script waits and falls back between GraphQL and `reviewlist` paths. Treat a successful dump under `booking_output/` as the evidence corpus for DEMO.

Custom dump root:

```bash
pnpm exec tsx scripts/ingest-booking-output.ts --root "C:/path/to/booking_output" --seed
```

Rows without review text are skipped. Production LIVE collection must use the Connectivity API — not runtime scraping inside the Next.js app.

---

## 9. Analytics definitions

Authoritative implementation: **`src/lib/analytics/compute.ts`** via **`GET /api/analytics`**.

| KPI / view | Definition |
|------------|------------|
| Total reviews | Count after active filters |
| Average rating | Mean of non-null ratings; portfolio is review-weighted; scale max **10** |
| This week / previous week | ISO week (Mon–Sun, UTC) average rating and count; delta vs previous week |
| Week-over-week scope | Uses property/sentiment/aspect filters but **ignores the date filter** so current vs previous week stay visible |
| Sentiment % | Label count ÷ analysed reviews |
| Aspect mentions | **One count per review per aspect** (not raw keyword frequency) |
| Negative aspect share | Mentions of an aspect ÷ negative reviews (used in Insights copy) |
| Comparison ranking | Withheld when sample size `n < 3` |

Sentiment uses AFINN (`sentiment` npm) plus a fixed keyword aspect taxonomy. It is **not** a Booking.com official score. Limitations: English-centric; weak on negation and mixed-language text. Always treat AI summaries as optional and labelled.

Aspect taxonomy (ops topics): cleanliness, check-in, staff/service, noise, facilities, location, room condition, value for money (+ food/breakfast and Wi‑Fi).

---

## 10. HTTP API map

| Method | Path | Purpose |
|--------|------|---------|
| `GET` | `/api/analytics` | KPIs, trends, aspects, comparison |
| `GET` | `/api/reviews` | Paginated / filtered reviews (+ optional `reviewId` focus) |
| `POST` | `/api/reviews/import` | CSV/JSON import (multipart file or JSON body; max **25 MB**) |
| `POST` | `/api/reviews/reset-demo` | Restore DEMO corpus |
| `POST` | `/api/reviews/[id]/reply` | Property reply helpers |
| `POST` | `/api/insights/generate` | Deterministic + optional AI insights (cached) |
| `GET` | `/api/data-source` | Current DEMO/LIVE mode |
| `GET` | `/api/booking-scores` | Official scores snapshot |
| `GET` | `/api/booking-sync/status` | Sync worker / last run status |
| `POST` | `/api/booking-sync/trigger` | Manual sync (when enabled) |

### Import payload (JSON)

Accepted fields include: `id`, `propertyId` / `propertyName`, `sourceReviewId`, `submittedAt` / `date`, `text`, `positiveText` / `pros`, `negativeText` / `cons`, `language`, `rating`, `reviewerName`, `isDemo`.  
CSV headers are snake_case equivalents (case-insensitive). Only `.csv` / `.json`.

When `APP_ACCESS_TOKEN` is set, mutation routes require:

```http
x-app-access-token: <token>
```

or `Authorization: Bearer <token>`.

---

## 11. Environment variables

Copy `.env.example` → `.env.local`. Never commit real secrets.

| Variable | Required | Purpose |
|----------|----------|---------|
| `DATABASE_URL` | **Yes** | Server-only Postgres URL |
| `NEXT_PUBLIC_BASE_URL` | No | Public app URL (default `http://localhost:3000`) |
| `APP_ACCESS_TOKEN` | Prod recommended | Gates import / reset / insights / manual sync |
| `AI_PROVIDER` | No | `openai` (default), `openrouter`, or `groq` |
| `OPENAI_API_KEY` / `OPENROUTER_API_KEY` / `GROQ_API_KEY` | No | Enables AI insight text |
| `BOOKING_SYNC_ENABLED` | No | Default `false` |
| `BOOKING_PROVIDER` | No | `disabled` or `connectivity` |
| `BOOKING_CLIENT_ID` / `BOOKING_CLIENT_SECRET` | LIVE | Connectivity machine account |
| `BOOKING_API_KEY` | LIVE optional | Pre-issued JWT (prefer client credentials) |
| `BOOKING_PROPERTY_MAP` | LIVE | JSON map of allowlisted property → Booking hotel IDs |
| `BOOKING_SYNC_INTERVAL_MINUTES` | No | Worker cadence (default `360`) |

Docker Compose Postgres URL (recommended for local):

```env
DATABASE_URL=postgresql://azzurro:azzurro@localhost:5432/azzurro_reviews
```

---

## 12. Scripts reference

| Command | What it does |
|---------|----------------|
| `pnpm dev` | Next.js development server → http://localhost:3000 |
| `pnpm build` | Production build |
| `pnpm start` | Serve production build |
| `pnpm lint` | ESLint |
| `pnpm typecheck` | TypeScript `tsc --noEmit` |
| `pnpm test` | Vitest unit/integration suite |
| `pnpm db:migrate` | Apply `db/migrations/*` |
| `pnpm db:seed` | Seed DEMO corpus into Postgres |
| `pnpm db:setup` | migrate + seed |
| `pnpm corpus:ingest-booking` | Rebuild DEMO JSON from `booking_output/` + reseed |
| `pnpm corpus:ingest` | Alternate normalize path for provided dumps |
| `pnpm booking-sync:worker` | Optional LIVE sync worker loop |

Quality gate (recommended before hand-in):

```bash
pnpm typecheck && pnpm lint && pnpm test && pnpm build
```

---

## 13. Docker

### Local database only (typical)

```bash
docker compose up -d
# Postgres: localhost:5432 / user azzurro / password azzurro / db azzurro_reviews
```

### Optional sync worker profile

```bash
docker compose --profile sync up -d booking-sync
```

Keep `BOOKING_SYNC_ENABLED=false` until real credentials exist.

### App container

```bash
docker build -t azzurro-review-insights .
docker run --env-file .env.local -p 3000:3000 azzurro-review-insights
```

The app image does **not** auto-migrate or auto-seed. Run `pnpm db:migrate` (and `db:seed` only for DEMO environments) against the target database first. Large `booking_output/` dumps are excluded from the image via `.dockerignore`.

---

## 14. Production notes

1. Set `DATABASE_URL` and a strong `APP_ACCESS_TOKEN`.
2. Run **`pnpm db:migrate` only** — do **not** auto-seed DEMO into production.
3. Enable Booking sync only with real Connectivity credentials + `BOOKING_PROPERTY_MAP`.
4. `pnpm build && pnpm start`.
5. Prefer a reverse proxy / VPN in front of the dashboard.
6. Secrets stay server-side; SQL is parameterized; API errors omit stack traces; mutation routes are rate-limited in-process.

---

## 15. Booking.com LIVE sync (optional)

Disabled by default. Uses the documented  
[Connectivity Guest Review API](https://developers.booking.com/connectivity/docs/review-api).

```bash
# .env.local
BOOKING_SYNC_ENABLED=true
BOOKING_PROVIDER=connectivity
BOOKING_CLIENT_ID=...
BOOKING_CLIENT_SECRET=...
BOOKING_PROPERTY_MAP={"azzurro-potts-point":{"bookingPropertyId":"REAL_ID","bookingUrl":"https://..."}}

pnpm db:migrate
pnpm booking-sync:worker
```

Manual trigger: `POST /api/booking-sync/trigger`  
Status UI: Overview → synchronisation panel · `GET /api/booking-sync/status`  
Code: `src/lib/booking-sync/`, `scripts/booking-sync-worker.ts`.

Do **not** invent Booking hotel IDs. Leave the map empty until Azzurro supplies authorised IDs.

---

## 16. UI / design system

The console UI follows a flat dark ops aesthetic (charcoal surfaces, single blue accent `#315fff`, hairline borders, dense tables):

- Tokens: `src/styles/tokens.css` (`--vc-*`)
- Globals + shell classes: `src/app/globals.css`
- Shell: `src/components/site/AppNav.tsx`, `ThemeToggle.tsx`
- Page chrome: `DashboardShell` (title strip + filter rail + content column)

Light theme is available via the top-bar toggle (`data-theme` on `<html>`).

---

## 17. Testing

```bash
pnpm test
```

Coverage focuses on:

- Analytics compute rules (averages, filters, week-over-week, negative-aspect share)
- Import parsing / validation
- DEMO vs LIVE data-source behaviour
- Booking sync normalize / config / retries
- Insight cache keys (incl. ISO week invalidation)
- API route wiring (live endpoints present; retired Hostaway/Google routes absent)
- DB mappers and review query helpers

---

## 18. Known limitations and assumptions

1. **No public Booking.com reviews API for this trial** — the DEMO corpus was collected offline with `scraper_reviews.py` (Playwright). LIVE production collection is intended via the authorised Connectivity Guest Review API when credentials exist; the dashboard does not scrape Booking.com at runtime.
2. **Scraping is brittle** — Booking markup, GraphQL payloads, and WAF challenges change. The collector has dual GraphQL + `reviewlist` paths and waits for WAF, but re-runs can still fail temporarily. Treat DEMO dumps as a snapshot, not a guaranteed live feed.
3. **Week-over-week uses ISO weeks in UTC** — not Sydney local time. Sparse weeks (few reviews) make deltas noisy; empty weeks show `—` rather than inventing scores.
4. **Aspect tagging is keyword-based** — English-centric; weak on sarcasm, negation, and non-English text. One review may match multiple aspects. Noise is separate from room condition as of analysis version `1.1.0` (re-seed or re-analyse existing DBs to refresh tags).
5. **Sentiment is approximate** — AFINN lexicon scores, not Booking’s official guest score. Official scores appear only when LIVE sync / scores endpoints provide them.
6. **DEMO vs LIVE never silently mix** — mode is stored in Postgres. Sync failures after LIVE activation keep genuine rows and surface an error; they do not fall back to DEMO.
7. **AI insight text is optional** — deterministic, evidence-backed insights always run; LLM summaries require a configured provider key and are labelled.
8. **Property display names** are product labels mapped to the four assignment URLs; confirm against Azzurro’s official Booking property records before external reporting.
9. **Legal / ToS** — only collect or sync reviews under rights you have (offline evidence for DEMO, Connectivity for LIVE, or caller-supplied authorised imports). Do not commit cookies, credentials, or personal access tokens.

## 19. Troubleshooting

| Symptom | Fix |
|---------|-----|
| App starts but KPIs empty / DB errors | Ensure `docker compose up -d` is healthy; `DATABASE_URL` matches Compose; run `pnpm db:setup` |
| `ECONNREFUSED 5432` | Start Postgres; check port conflicts |
| Port 3000 in use | Stop other Node/Next processes; or use `pnpm exec next dev -p 3001` |
| DEMO banner missing after import | Import activates LIVE mode by design; use **Restore demo data** / `POST /api/reviews/reset-demo` |
| Build fails on favicon | Ensure `src/app/favicon.ico` and `public/favicon.ico` exist |
| AI insights unavailable | Expected without an API key — deterministic insights still render |
| LIVE sync does nothing | Confirm `BOOKING_SYNC_ENABLED=true`, provider `connectivity`, and a real `BOOKING_PROPERTY_MAP` |
| pnpm not found | `corepack enable` then retry, or install pnpm 10.15.1 |

---

## 20. Submission package

Hand-in layout (also produced as `submission.zip` at the repo root):

```text
submission/
  README.md                     ← short pointer (how to run)
  azzurro-review-insights/      ← full runnable project
```

Contents of `azzurro-review-insights/` include source, `README.md` (this report), `setup-and-run.bat`, `scraper_reviews.py`, `booking_output/` sample dumps, `src/data/demo-booking-reviews.json`, Docker Compose, migrations, and `.env.example`.

**Excluded from the package:** `node_modules`, `.next`, `.git`, `.cursor`, `.env.local`, and other secrets.

Unpack (or open `submission/`), then either:

- Double-click **`azzurro-review-insights/setup-and-run.bat`** (Windows), or  
- Follow **§3 Quick start** inside `azzurro-review-insights/`

After first seed you get ~5,958 DEMO reviews across all four properties, with aspect analysis version **1.1.0** (noise separated from room condition).

---

## 21. Licence

MIT — see `LICENSE`. Adapted from the original Reviews Dashboard baseline and extended for Azzurro Hotels review intelligence.

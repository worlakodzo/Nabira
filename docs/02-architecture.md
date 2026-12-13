# 02 · Architecture

## Stack

| Layer | Choice | Version (13 Dec 2026) |
|---|---|---|
| Hosting + backend | AWS Amplify Gen 3 (`aws amplifygen3`), free Basic plan | CLI in AWS CLI 2.43 |
| Web framework | Next.js App Router, React, TypeScript | Next 16.5.1, React 19.3 |
| Styling | Tailwind CSS v4 (CSS tokens in `src/app/globals.css`) | 4.3 |
| Database | Amplify Gen 3 managed Postgres, reached through `@aws-amplifygen3/db-js` + `pg` | db-js 1.0 |
| AI | Claude **Opus 5.5** on Amazon Bedrock (`anthropic.claude-opus-5-5`) through the official Anthropic SDK's Bedrock client (`@anthropic-ai/bedrock-sdk`, `AnthropicBedrockMantle`). Deployed: Amplify `bedrock` integration role (no key). Local: Bedrock API key or AWS login | bedrock-sdk 1.3, Phase 3 |
| Canvas | React Flow (`@xyflow/react`) | 13.x, Phase 2 |
| Validation | zod 4 | |
| Tests | vitest (unit + integration against the local stack) | 5.x |
| Runtime | Node.js 24 (`.nvmrc`); Amplify builds on Node 24 | |

## How a request flows

```
Browser (Live page, polling every 2.5s)
  ├─ POST /api/w/:world/tick            → engine.tick()   (advances at most once per tick_interval)
  ├─ GET  /api/w/:world/events?after=N  → new events since cursor N
  └─ GET  /api/w/:world                 → KPIs
        │
Next.js route handlers (src/app/api/**)   ← all access checks (src/server/http.ts)
        │
src/server/engine  ── uses ──>  src/domain (pure rules: no I/O)
        │                        src/server/agents (AI hooks, rules fallback)
        ▼
Postgres (amplify_admin via db-js; RLS on, no anon/authenticated grants)
```

## Modules

```
src/
├─ domain/                 pure TypeScript. Unit tested. No DB, no AI, no fetch.
│  ├─ types.ts             RunState, WorldSettings, ReplenishmentRequest, quotes…
│  ├─ replenishment.ts     reorder check, quantity, stock status, days of cover
│  ├─ scoring.ts           deterministic supplier ranking
│  ├─ negotiation.ts       when to negotiate; simulated supplier counter-offer
│  ├─ policy.ts            approval route (auto vs human)
│  ├─ stateMachine.ts      legal transitions, pipeline segments
│  ├─ suppliers.ts         simulated RFQ/reply/negotiation message text
│  ├─ quoteParser.ts       rules-based quote parser (AI fallback)
│  └─ seed.ts              demo shop, suppliers, offers, default settings
├─ server/
│  ├─ db.ts                pg pool via db-js (local stack / deployed branch)
│  ├─ events.ts            emit(); canvas node ids
│  ├─ worlds.ts            showcase/sandbox create, seed, reset, purge
│  ├─ engine/engine.ts     tick, run steps, human actions (approve, receive)
│  ├─ agents/              quoteParsing.ts (AI→rules); Phase 3: ai.ts, chat, explanations
│  ├─ connectors/          Phase 4: types.ts, demo.ts, csv.ts, zoho/
│  ├─ queries.ts           read models for the API
│  └─ http.ts              handle(), errors, body validation, world access
├─ app/
│  ├─ api/**/route.ts      HTTP API (docs/05-api.md)
│  └─ (pages)              Live, Agents, Inventory, Purchasing, Suppliers, Integrations (Phase 2)
└─ components/
migrations/                SQL migrations (the only schema source)
```

## Worlds

A **world** is an isolated copy of the whole simulation: items, suppliers, runs and events.

| | Showcase (`id = showcase`) | Sandbox (`id = sbx_<20 chars>`) |
|---|---|---|
| Who | Everyone, read-only | One browser (HttpOnly cookie `nabira_sandbox`) |
| Created | On first request (`ensureShowcase`) | `POST /api/sandbox` |
| Simulator | Running | Paused until the visitor starts it |
| Approval | Policy: auto-approve ≤ GHS 20,000 after 8 s | Always asks the visitor |
| Goods receipt | Simulated receiving clerk, after lead time | The visitor confirms |
| Lifetime | Permanent (owner can reset) | 24 h, then purged |
| Data mode | `demo`, or `connected` once the owner connects Zoho | `demo` or `csv` |

## The lazy tick

Amplify Gen 3 has **no cron, no background jobs and no WebSockets**, so time moves only when someone is watching:

1. Every open Live page calls `POST /api/w/:world/tick` every few seconds.
2. The engine claims the tick with one conditional update:
   ```sql
   update worlds set last_tick_at = now(), tick_count = tick_count + 1
    where id = $1 and (last_tick_at is null or last_tick_at <= now() - tick_interval)
   returning *
   ```
   The row lock means 50 concurrent viewers produce **one** tick (tested). Background ticks claim with `FOR UPDATE SKIP LOCKED`, so while a tick is busy (AI calls take seconds) other viewers return at once instead of queueing; deliberate actions (Sell once, Step) wait for the lock, so a click is never dropped (tested).
3. Within that transaction: consume (if the simulator is running), evaluate inventory, then advance each due run by one step.
4. Each step sets `next_action_at = now + stepDelayMs`, so steps are spread out and visible on the canvas.

No viewers means no ticks, which means no database compute, which keeps us inside the free plan. A daily GitHub Actions ping keeps the backend from being paused after 7 idle days ([10-runbook.md](10-runbook.md#keep-alive)).

## Security model

- **The browser never touches Postgres.** All tables have RLS enabled and **no grants** to `anon`/`authenticated`, so the Amplify Data API returns nothing (the `no_api_grant` warnings at migration time are expected). Server code connects as `amplify_admin` through db-js.
- **World isolation** is enforced in `resolveWorld()` (`src/server/http.ts`): the showcase is read-only through the API; a sandbox answers only to the cookie that created it.
- **Inputs** are validated with zod; unknown fields are rejected (`.strict()`).
- **Secrets** (Zoho client secret, encryption key) live in Amplify Gen 3 secrets (`aws amplifygen3 var set --secret`). OAuth tokens are AES-256-GCM encrypted before they are written to `private.integration_secrets`.
- **Supplier floor prices** (the simulated suppliers' negotiation limit) are never returned by the API.
- **Bedrock routes** are public URLs: chat is rate-limited per IP hash per hour, and the deterministic flow never depends on the model.
- **HTTP headers** (`next.config.ts`): `X-Content-Type-Options`, `Referrer-Policy`, `X-Frame-Options: DENY`, `Permissions-Policy` everywhere; in production also a Content-Security-Policy (same-origin, plus the Amplify backend for the owner sign-in; `frame-ancestors 'none'`, `object-src 'none'`) and HSTS.
- **AI spend**: the engine's own AI calls draw from an hourly budget per world (`NABIRA_AI_CALLS_PER_HOUR_SHOWCASE` 60, `…_SANDBOX` 40); over budget it uses the rules parser and templates. Chat and notes are rate-limited per visitor.
- **Purchases**: no PO without an approval record (checked again at order time); one PO per run, enforced by the unique `idempotency_key`.

## Deployed vs local

| | Local | Deployed (Amplify Gen 3) |
|---|---|---|
| Postgres | Docker container from `aws amplifygen3 local run` (host port 5433 here) | Managed branch database through its relay |
| How db-js finds it | `AMPLIFY_BACKEND_URL` (set by `local run`) or `NABIRA_LOCAL_BACKEND_URL` | `AMPLIFY_BACKEND_BRANCH_ARN` + `AMPLIFY_DATABASE_*`, injected per deployment |
| Credentials | Fixed local password | Short-lived AWS Sign-In token (pool refreshes per connection) |
| Bedrock | `AWS_BEARER_TOKEN_BEDROCK` (Bedrock API key) in `.env.local`, or your AWS login; or `AI_ENABLED=false` | The integration's scoped role, no key |

# 02 · Architecture

> Last verified against the code: 13 Dec 2026.

## Stack

| Layer | Choice | Version |
|---|---|---|
| Hosting + backend | AWS Amplify Gen 3 (`aws amplifygen3`), free Basic plan. Environments: production (https://nabira.amplify.app) and preview | CLI in AWS CLI 2.43 |
| Web framework | Next.js App Router, React, TypeScript | Next 16.5.1, React 19.3 |
| Styling | Tailwind CSS v4 (tokens in `src/app/globals.css`); light theme by default, dark/system optional | 4.3 |
| Database | Amplify Gen 3 managed Postgres, reached only from server code through `@aws-amplifygen3/db-js` + `pg` | db-js 1.0 |
| Auth | Amplify Gen 3 auth (email + password), **invite-only**, used only for the workspace owner (`/owner`) | auth-js 1.0 |
| AI | Claude **Opus 5.5** on Amazon Bedrock via `@anthropic-ai/bedrock-sdk`. Deployed: classic InvokeModel endpoint (`NABIRA_BEDROCK_API=runtime`, model `us.anthropic.claude-opus-5-5`) with the Amplify Bedrock integration role, **no API key**. Local: Bedrock Messages API (`mantle`, `anthropic.claude-opus-5-5`) with a Bedrock API key | bedrock-sdk 1.3 |
| Canvas | React Flow (`@xyflow/react`) | 13.1 |
| Validation | zod 4 | |
| Tests | vitest (unit; integration against the local Postgres), playwright-core e2e driving installed Chrome | vitest 5 |
| Runtime | Node.js 24 (`.nvmrc`); Amplify builds on Node 24 | |

## Agents: code and AI

**The agents are workflow code, not autonomous LLM loops.** The workflow engine (`src/server/engine/engine.ts`) runs every step of the Consumption Simulator, the Inventory Agent and the Procurement Agent, in a fixed order, and makes every decision. Claude is called at four specific points, to read or write language. It never decides a number, a supplier, an approval or an order.

| Agent | What it does | Who does it |
|---|---|---|
| **Consumption Simulator** | Sells stock on a fixed rotation | Engine code. **No AI** |
| **Inventory Agent** | Detects stock ≤ reorder point; calculates target − stock; opens one run per item; hands the request over; adds received stock | Engine code. **No AI in the workflow.** Claude only answers questions in its "Try it" chat |
| **Procurement Agent** | Finds suppliers; sends RFQs; collects replies; **reads replies**; ranks offers; decides whether to negotiate; **words the counter-offer**; routes approval; creates the PO; handles receipt | Engine code for every step and decision. Claude reads the replies and words the counter-offer (in bold) |

### The four places Claude is used

| # | Use | Where in the code | When | What the model may do | If AI is off, fails, is slow (> `AI_TIMEOUT_MS`) or over budget |
|---|---|---|---|---|---|
| 1 | **Read a supplier's reply** into `unit_price`, `available_qty`, `lead_days`, `terms` | `agents/quoteParsing.ts` (structured output + zod) | Each round-1 quote, in the Quotes step | Extract only; `null` for anything not stated. Output must be complete, positive and in GHS or it's discarded | Rules parser (`domain/quoteParser.ts`); `quotes.parsed_by` records which |
| 2 | **Word the negotiation message** | `agents/writing.ts → writeCounterOffer` | Only when the best-ranked offer isn't the cheapest | Phrase the ask; must contain both prices exactly or it's discarded. The supplier's answer is calculated by the engine | Fixed template; `negotiation_sent.data.written_by` records which |
| 3 | **Recommendation note** ("Procurement Agent's note") | `agents/writing.ts → explainRecommendation`, `POST /runs/:id/explain` | When someone opens a run page; cached per (winner, price, strategy, decision) | Explain the engine's ranking from the data given | Note not shown |
| 4 | **"Try it" chat** | `agents/chat.ts` (tool runner) | When someone asks | Call **five read-only tools** (`list_items`, `list_runs`, `get_run`, `list_suppliers`, `get_overview`); answer in text. Both agents share the tools; they differ only in system prompt | 503 "AI is switched off"; errors show in the chat |

Not done by AI: RFQ messages and the simulated suppliers' replies (templates in `domain/suppliers.ts`), the round-2 reply (rules parser), the ranking, negotiation outcome, approval routing, POs and receipts.

**Cost controls:** uses 1 and 2 draw from an hourly per-world budget (`NABIRA_AI_CALLS_PER_HOUR_SHOWCASE` 60 / `…_SANDBOX` 40) and fall back when it's used up. Use 3 is rate-limited to 120 generations, and use 4 to `NABIRA_CHAT_PER_HOUR` (30) messages, per visitor IP hash per hour.

The Agents pages in the app show the same split: a "Where Claude is used" list on each agent's Overview, and its Tools page separates workflow steps (code) from chat tools (Claude, read-only).

## How a request flows

```
Every open page (the app shell)
  └─ POST /api/w/:world/tick every 2.5 s → engine.tick()  (advances at most once per tick interval)
Live page
  ├─ GET /api/w/:world/events?after=N every 2.5 s → new events since cursor N (canvas + feed)
  └─ GET /api/w/:world, /runs, /runs/:id, /suppliers (react-query polling)
Other pages poll their own data (items, runs, suppliers, integrations) every 2.5–10 s.
        │
Next.js route handlers (src/app/api/**)   ← access checks, zod validation, rate limits (src/server/http.ts, rateLimit.ts)
        │
src/server/engine ── uses ──> src/domain (pure rules, no I/O)
        │            └──────> src/server/agents (the four Claude uses above, each with its fallback)
        │            └──────> src/server/connectors/zoho (PO mirroring when the source is Zoho)
        ▼
Postgres (amplify_admin via db-js; RLS on, no anon/authenticated grants)
```

## Modules (every file that exists)

```
src/
├─ domain/                   pure TypeScript, unit tested. No DB, no AI, no network
│  ├─ types.ts               RunState, WorldSettings, ApprovalMode, InventorySource, quotes…
│  ├─ replenishment.ts       reorder check, quantity, stock status, days of cover
│  ├─ scoring.ts             deterministic supplier ranking
│  ├─ negotiation.ts         when to negotiate; simulated supplier's counter-offer price
│  ├─ policy.ts              approval route: human / threshold / autonomous + daily cap
│  ├─ stateMachine.ts        legal transitions, pipeline segments
│  ├─ suppliers.ts           RFQ, supplier reply and negotiation templates (simulated text)
│  ├─ quoteParser.ts         rules-based quote parser (the AI fallback)
│  ├─ offers.ts              deterministic simulated offers for new SKUs
│  ├─ csv.ts                 CSV parsing and validation
│  └─ seed.ts                demo shop, suppliers, offers, default settings
├─ agents/definitions.ts     the three agents as shown in the app (steps, where Claude is used, chat prompts)
├─ server/
│  ├─ db.ts                  pg pool via db-js
│  ├─ events.ts              emit(); canvas node ids
│  ├─ worlds.ts              showcase/sandbox create, seed, reset, purge
│  ├─ engine/engine.ts       tick, every run step, human actions (approve, receive)
│  ├─ inventory.ts           internal inventory: add, edit, adjust stock, archive
│  ├─ agents/ai.ts           Bedrock client, model, timeout, hourly AI budget
│  ├─ agents/quoteParsing.ts Claude use 1 (+ rules fallback)
│  ├─ agents/writing.ts      Claude uses 2 and 3
│  ├─ agents/chat.ts         Claude use 4 (read-only tools)
│  ├─ connectors/csv.ts      CSV import / re-import / disconnect
│  ├─ connectors/zoho/       client.ts (OAuth + API), service.ts (connect, sync, PO mirroring, disconnect)
│  ├─ owner.ts               owner session check (Amplify auth + NABIRA_OWNER_EMAILS)
│  ├─ crypto.ts              AES-256-GCM for tokens; HMAC-signed OAuth state
│  ├─ rateLimit.ts           per-visitor rate limits and the AI budget
│  ├─ queries.ts             read models for the API
│  └─ http.ts                handle(), errors, body validation, world access
├─ app/
│  ├─ api/**/route.ts        HTTP API (docs/05-api.md)
│  ├─ (app)/…                pages: Live, Agents (+ detail), Inventory, Purchasing (+ run), Suppliers, Integrations, Owner (+ reset); error and 404 pages
│  └─ layout.tsx, global-error.tsx, icon.svg
├─ components/               shell (sidebar, top bar, theme switch), live canvas, settings dialog, UI kit
└─ lib/                      typed API client, hooks, formatting, browser auth client
migrations/                  3 SQL migrations (the only schema source)
e2e/smoke.mjs                real-browser smoke test
scripts/bedrock-smoke.mts    Bedrock connectivity check
```

There is **no shared connector interface type**: CSV and Zoho are separate modules that write into the same `items` and `suppliers` tables (each item records its `source`). The engine calls the Zoho module directly to mirror purchase orders. See [08-integrations.md](08-integrations.md).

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
| Inventory source (`settings.inventorySource`) | `internal`; the owner can switch it to `zoho_inventory` once Zoho is connected | `internal`, or `csv` after an import |
| Settings | Read-only for everyone in the app (the owner can switch the source and reset it from `/owner`) | Editable in the Settings dialog |

## The lazy tick

Amplify Gen 3 has **no cron, no background jobs and no WebSockets**, so time moves only when someone is watching:

1. Every open page (the app shell's `useTicker`) calls `POST /api/w/:world/tick` every 2.5 s while the tab is visible.
2. The engine claims the tick with one conditional update:
   ```sql
   update worlds set last_tick_at = now(), tick_count = tick_count + 1
    where id = $1 and (last_tick_at is null or last_tick_at <= now() - tick_interval)
   returning *
   ```
   The row lock means concurrent viewers produce **one** tick per interval (an integration test fires 5 at once). Background ticks claim with `FOR UPDATE SKIP LOCKED`, so while a tick is busy (AI calls take seconds) other viewers return at once instead of queueing; deliberate actions (Sell once, Step) wait for the lock, so a click is never dropped (tested).
3. Within that transaction: consume (if the simulator is running), evaluate inventory, then advance each due run by one step.
4. Each step sets `next_action_at = now + stepDelayMs`, so steps are spread out and visible on the canvas.

No viewers means no ticks, which means no database compute, which keeps us inside the free plan. A daily GitHub Actions ping keeps the backend from being paused after 7 idle days ([10-runbook.md](10-runbook.md#keep-alive)).

## Security model

- **The browser never touches Postgres.** All tables have RLS enabled and **no grants** to `anon`/`authenticated`, so the Amplify Data API returns nothing (the `no_api_grant` warnings at migration time are expected). Server code connects as `amplify_admin` through db-js.
- **World isolation** is enforced in `resolveWorld()` (`src/server/http.ts`): the showcase is read-only through the API; a sandbox answers only to the cookie that created it.
- **Inputs** are validated with zod; unknown fields are rejected (`.strict()`).
- **Owner actions** (connect/sync/disconnect Zoho, switch the showcase source, reset it) require a signed-in Amplify auth user whose email is in `NABIRA_OWNER_EMAILS`; public sign-up is disabled (`disableSignUp`). Visitors never sign in.
- **Secrets** (Zoho client secret, `NABIRA_ENCRYPTION_KEY`, `NABIRA_IP_SALT`) live in Amplify Gen 3 secrets (`aws amplifygen3 var set --secret`). OAuth tokens are AES-256-GCM encrypted before they are written to `private.integration_secrets`.
- **Supplier floor prices** (the simulated suppliers' negotiation limit) are never returned by the API.
- **AI routes** are public URLs: chat and notes are rate-limited per IP hash per hour, and the workflow never depends on the model (every Claude use has a fallback or is optional).
- **HTTP headers** (`next.config.ts`): `X-Content-Type-Options`, `Referrer-Policy`, `X-Frame-Options: DENY`, `Permissions-Policy` everywhere; in production also a Content-Security-Policy (same-origin, plus the Amplify backend for the owner sign-in; `frame-ancestors 'none'`, `object-src 'none'`) and HSTS.
- **AI spend**: the engine's own AI calls draw from an hourly budget per world (`NABIRA_AI_CALLS_PER_HOUR_SHOWCASE` 60, `…_SANDBOX` 40); over budget it uses the rules parser and templates. Chat and notes are rate-limited per visitor.
- **Purchases**: no PO without an approval record (checked again at order time); one PO per run, enforced by the unique `idempotency_key`.

## Deployed vs local

| | Local | Deployed (Amplify Gen 3) |
|---|---|---|
| Postgres | Docker container from `aws amplifygen3 local run` (host port 5433 here) | Managed branch database through its relay |
| How db-js finds it | `AMPLIFY_BACKEND_URL` (set by `local run`) or `NABIRA_LOCAL_BACKEND_URL` | `AMPLIFY_BACKEND_BRANCH_ARN` + `AMPLIFY_DATABASE_*`, injected per deployment |
| Credentials | Fixed local password | Short-lived AWS Sign-In token (pool refreshes per connection) |
| Bedrock | `NABIRA_BEDROCK_API=mantle` (default), `anthropic.claude-opus-5-5`, credentials from `AWS_BEARER_TOKEN_BEDROCK` (Bedrock API key) in `.env.local` or your AWS login; or `AI_ENABLED=false` | `NABIRA_BEDROCK_API=runtime` (InvokeModel), `us.anthropic.claude-opus-5-5`, the Amplify Bedrock integration's scoped role, no key (its role isn't allowed `bedrock-mantle:CreateInference`) |
| Owner sign-in | Local stack auth (reset emails land in Mailpit) | Branch auth; reset emails from Amplify's shared no-reply address |

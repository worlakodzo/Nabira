# 07 · Environment variables and secrets

**Where they come from:**
- **Injected**: set by `aws amplifygen3 local run` (locally) or by each Amplify deployment. Never set these yourself.
- **Variable**: `aws amplifygen3 var set NAME value -e preview -e production`.
- **Secret**: `aws amplifygen3 var set NAME value --secret -e …`. Read at runtime, never in code or committed files.
- **Local**: `.env.local` (git-ignored) for things `local run` doesn't set.

Never put a `DATABASE_URL` in any env file: db-js resolves the database. Nothing here may be prefixed `NEXT_PUBLIC_`, because none of it is safe in a browser.

## Injected by Amplify

| Name | Where | Used by |
|---|---|---|
| `AMPLIFY_BACKEND_URL` | local + deployed | db-js (locally it identifies the stack) |
| `AMPLIFY_BACKEND_PUBLISHABLE_KEY` | local + deployed | Not used: the browser never calls the Data API |
| `AMPLIFY_BACKEND_BRANCH_ARN` | deployed | db-js: which branch database |
| `AMPLIFY_DATABASE_HOST`, `_PORT`, `_NAME` | deployed | db-js: the branch's Postgres relay |
| `BEDROCK_REGION` | deployed (Bedrock integration) | AI client |
| `BEDROCK_MODEL_ID` | deployed, only if the integration pins a model (`--arn`) | AI client (falls back to `AI_MODEL_ID`) |

## Nabira: application

| Name | Kind | Default | Purpose |
|---|---|---|---|
| `NABIRA_SHOWCASE_TICK_MS` | variable | `3000` | Showcase tick interval (applied when the showcase is first created) |
| `NABIRA_SANDBOX_TICK_MS` | variable | `2000` | Sandbox tick interval at creation |
| `NABIRA_SANDBOX_TTL_HOURS` | variable | `24` | Sandbox lifetime and cookie max-age |
| `NABIRA_DB_POOL_MAX` | variable | `5` | pg pool size per server instance |
| `NABIRA_VERSION` | variable | `dev` | Shown by `/api/health`; set to the git SHA in CI |

## Nabira: AI (Phase 3)

| Name | Kind | Default | Purpose |
|---|---|---|---|
| `AI_ENABLED` | variable | `false` | Master switch. `false` = rules parser and templated text; the workflow is unaffected |
| `NABIRA_BEDROCK_API` | variable | `mantle` | `mantle` (Bedrock Messages API) or `runtime` (InvokeModel). **Deployed: `runtime`**, because the Amplify Bedrock integration role can't call `bedrock-mantle:CreateInference` |
| `AI_MODEL_ID` | variable | `anthropic.claude-opus-5-5` (mantle) / `us.anthropic.claude-opus-5-5` (runtime) | Bedrock model id for quote parsing, explanations and chat (Claude Opus 5.5). Quote parsing runs at `effort: low` to keep it fast and cheap |
| `BEDROCK_REGION` | variable | `us-east-1` | Region for Bedrock calls. Locally, the region your API key was created in |
| `AWS_BEARER_TOKEN_BEDROCK` | **local secret only** | — | Bedrock API key, read automatically by `@anthropic-ai/bedrock-sdk`. Only in `.env.local`; never committed, never set on the deployed app (it uses the integration role) |
| `AI_TIMEOUT_MS` | variable | `8000` | Per call; on timeout, fall back to rules |
| `NABIRA_CHAT_PER_HOUR` | variable | `30` | Chat messages per IP hash per hour (429 after) |
| `NABIRA_SANDBOXES_PER_HOUR` | variable | `10` | New sandboxes per IP hash per hour |
| `NABIRA_AI_CALLS_PER_HOUR_SHOWCASE` | variable | `60` | Engine AI calls (quote reading, negotiation wording) per hour for the showcase; then deterministic fallbacks |
| `NABIRA_AI_CALLS_PER_HOUR_SANDBOX` | variable | `40` | Same, per sandbox |
| `NABIRA_LOCAL_BACKEND_URL` | local | — | (see below) |
| `NABIRA_IP_SALT` | **secret** | — | Salt for hashing IPs in rate-limit buckets (never store raw IPs) |

Locally, put a Bedrock API key in `.env.local` as `AWS_BEARER_TOKEN_BEDROCK`, or run `aws login` (the SDK falls back to the AWS credential chain). Check it with `npm run ai:smoke`. Or leave `AI_ENABLED=false`.

## Nabira: Zoho Inventory (Phase 4)

| Name | Kind | Example | Purpose |
|---|---|---|---|
| `ZOHO_CLIENT_ID` | variable | `1000.XXXX` | From the Zoho API console (server-based client) |
| `ZOHO_CLIENT_SECRET` | **secret** | — | Never in the browser, never logged |
| `ZOHO_ACCOUNTS_DOMAIN` | variable | `accounts.zoho.com` | Data-centre accounts host (`.eu`, `.in`, `.com.au`, … per org) |
| `ZOHO_API_DOMAIN` | variable | `www.zohoapis.com` | Data-centre API host; Zoho also returns `api_domain` on token exchange, which wins |
| `ZOHO_REDIRECT_URI` | variable | `https://<app-url>/api/integrations/zoho/callback` | Must exactly match the Zoho console entry, one per environment |
| `ZOHO_SCOPES` | variable | see [08-integrations.md](08-integrations.md) | Least privilege |
| `ZOHO_DAILY_PO_CAP` | variable | `10` | Max Zoho purchase orders per day from the showcase |
| `ZOHO_ORGANIZATION_ID` | variable | first org | Pick a specific Zoho organization when the account has several |
| `ZOHO_SYNC_MINUTES` | variable | `10` | Minimum minutes between automatic syncs (protects Zoho API limits) |
| `NABIRA_ENCRYPTION_KEY` | **secret** | 32 random bytes, base64 | AES-256-GCM key for OAuth tokens at rest. `openssl rand -base64 32` |
| `NABIRA_OWNER_EMAILS` | variable | `worlako@inceptionforce.com` | Comma-separated. Only these signed-in users can connect, sync or disconnect Zoho, switch the showcase source or reset it |
| `AMPLIFY_BACKEND_URL`, `AMPLIFY_BACKEND_PUBLISHABLE_KEY` | injected, inlined into the browser build | — | Used only by the `/owner` sign-in page (`next.config.ts env`). Public by design: the key reaches `/auth`; tables have no grants |

## Local and test only

| Name | Purpose |
|---|---|
| `NABIRA_LOCAL_BACKEND_URL` | Backend URL for scripts and tests started **outside** `local run` (e.g. `http://localhost:3001`). The integration tests default to this |
| `NABIRA_LOCAL_FORCE` | `true` = treat a non-loopback backend URL as the local stack (Docker: `host.docker.internal`) |
| `NABIRA_DB_HOST`, `NABIRA_DB_PORT` | Override the Postgres host and port the stack reports (Docker: the stack container's name and `5432`) |
| `STACK`, `STACK_PORT` | `docker-compose.test.yml`: the stack container name (`aws amplifygen3 local status`) and gateway port |

## GitHub Actions (keep-alive)

| Name | Kind | Purpose |
|---|---|---|
| `NABIRA_URL` | repository variable | Production URL; the daily workflow calls `/api/health` and `/api/w/showcase/tick` |

See `.env.example` for a local template.

## What's set on `preview` (13 Dec 2026)

| Key | Value |
|---|---|
| `AI_ENABLED` | `true` |
| `AI_MODEL_ID` | `us.anthropic.claude-opus-5-5` |
| `NABIRA_BEDROCK_API` | `runtime` |
| `NABIRA_IP_SALT` | secret (random) |
| `NABIRA_OWNER_EMAILS` | `worlako@inceptionforce.com` |
| `NABIRA_ENCRYPTION_KEY` | secret (random 32 bytes) |
| `ZOHO_CLIENT_ID`, `ZOHO_CLIENT_SECRET` | **not set yet**: owner creates the Zoho API client ([08-integrations.md](08-integrations.md#setting-it-up-owner-once)) |
| `BEDROCK_REGION` | from the `nabira_ai` Bedrock integration (us-east-1) |

`aws amplifygen3 var list -e preview --app nabira --all` shows them. **Production has the same set** (13 Dec 2026), with its own random `NABIRA_IP_SALT` and `NABIRA_ENCRYPTION_KEY`; the `nabira_ai` Bedrock integration is connected to both environments.

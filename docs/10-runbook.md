# 10 · Runbook

## Prerequisites

| Tool | Version | Check |
|---|---|---|
| Node.js | **24** (`.nvmrc`); the Amplify SDKs need ≥ 22.12 | `nvm use` → `node -v` |
| Docker Desktop | running | `docker info` |
| AWS CLI v2 with `amplifygen3` | 2.43+ | `aws amplifygen3 help` |
| AWS credentials | only to deploy or use Bedrock | `aws login`, then `aws sts get-caller-identity` |

## Run locally

```bash
cd Nabira
nvm use                       # Node 24
npm install
aws amplifygen3 local run     # Postgres + auth gateway in Docker, applies migrations, then `npm run dev`
```

`local run` stays in the foreground and prints the ports. On this machine: app **http://localhost:3000**, gateway `:3001`, Postgres `:5433`, local console `:54323`, Mailpit `:8026`. Ports move to the next free one if taken, and are recorded in `amplify.local.json`.

- First run pulls the backend image from ECR Public (several minutes; no AWS login needed).
- Open http://localhost:3000. The showcase world is created and seeded on the first request, and starts ticking while the page is open.
- `aws amplifygen3 local status` shows the stack; `aws amplifygen3 local stop` stops it (keeps data).
- **Ask before** `aws amplifygen3 local reset` / `local destroy`: they wipe the local database.

Useful while developing:
```bash
aws amplifygen3 local db query "select id, kind, tick_count from public.worlds"
aws amplifygen3 local db connect          # psql into the local stack
```

## Tests

```bash
npm test                    # unit: src/domain (36 tests, no DB)
npm run test:integration    # engine against the local Postgres (stack must be running)
npm run typecheck
npm run lint
```

```bash
npm run test:e2e                                              # real-browser smoke test (12 checks) against localhost:3000
BASE_URL=https://preview-fwz3--nabira.amplify.app npm run test:e2e   # against a deployment
```
The e2e suite drives your installed Chrome through `playwright-core` (no browser download; `CHROME_PATH` to override, `HEADED=1` to watch). It creates its own sandbox and covers: Live canvas, How-this-works, theme switch, agent Try it ↔ Activity, a full purchase clicked through the UI (sell → approve → quick confirm receipt → restocked), adding an item, CSV import, Settings, and **no uncaught page errors**. Failures save `e2e/failure-N.png`.

Integration tests create throwaway sandboxes and delete them afterwards. They reach the stack at `NABIRA_LOCAL_BACKEND_URL` (default `http://localhost:3001`).

## Test the production build in Docker

Amplify doesn't deploy with Docker. This runs `next build` + `next start` in a container against the local stack, to catch production-only issues.

```bash
aws amplifygen3 local run                                  # stack up
aws amplifygen3 local status                               # note the container name, e.g. amplify_nabira-160800
STACK=amplify_nabira-160800 docker compose -f docker-compose.test.yml up --build -d
curl http://localhost:3100/api/health                      # {"ok":true,...}
docker compose -f docker-compose.test.yml down
```

How it connects: the app container joins the stack's Docker network (`<STACK>_net`). It asks the gateway for DB credentials at `host.docker.internal:3001`, because the stack only answers loopback or `host.docker.internal` callers, then connects to Postgres directly at `<STACK>:5432`.

## Schema changes

```bash
aws amplifygen3 local migration create --description "add xyz"   # creates migrations/<timestamp>_add_xyz.sql
# write SQL; every new table: enable row level security, no grants (server-only access)
aws amplifygen3 local migration apply
aws amplifygen3 local migration list                             # nothing pending
```
Never edit an applied migration. There are no down-migrations: write a new one. `deploy` applies destructive SQL without asking, so review drops before deploying.

## Deploy (Amplify Gen 3)

> Each deploy creates or changes real resources in the AWS account. **Production deploys need the owner's explicit go-ahead.**

```bash
aws login                                   # or configure a profile
aws amplifygen3 app list                    # verifies credentials
npm run build                               # optional local check
aws amplifygen3 deploy                      # → preview environment; prints the URL
```
Before the first production deploy:
1. `aws amplifygen3 integration connect bedrock --name nabira_ai --app nabira --env preview` (done), then `aws amplifygen3 integration connect --name nabira_ai --app nabira --env production` (done). Call the chosen model once in the Bedrock console first.
2. Set variables and secrets ([07-environment.md](07-environment.md)): `aws amplifygen3 var set AI_ENABLED true -e preview` …
3. Check the preview URL end to end (the S1 scenario in a sandbox).
4. `aws amplifygen3 deploy -e production`, **only after the owner confirms**.

Logs: `aws amplifygen3 logs` (see the skill's `logs.md`). Rollback: `aws amplifygen3 deployment rollback` (production needs confirmation; it doesn't roll back the database).

## Environments

| Environment | URL | Notes |
|---|---|---|
| preview | https://preview-fwz3--nabira.amplify.app | First deployed 13 Dec 2026 (`bv5p74rrev`), us-east-1, backend branch `source-upload` |
| **production** | **https://nabira.amplify.app** | First deployed 13 Dec 2026 (`wpopbj6oni`) with the owner's go-ahead; backend branch `production`, own database (3 migrations). Redeploy: `aws amplifygen3 deploy -e production --app nabira`, only with the owner's go-ahead |

Production check (13 Dec): `/api/health` ai=true; Data API `42501`; sign-up `EMAIL_PASSWORD_SIGN_UP_DISABLED`; CSP present; AI chat answered from production data; **e2e 12/12** (`BASE_URL=https://nabira.amplify.app npm run test:e2e`).

Post-deploy smoke test (13 Dec, preview): all 7 pages 200; showcase ticks; sandbox cement cycle completed (Suame, GHS 7,520, saved GHS 320, PO-0001 received, stock 120); cross-browser sandbox → 403; showcase write → 403; Data API on every table → `42501`; cookie HttpOnly + Secure.

## Owner account

The `/owner` page signs in with Amplify Gen 3 auth (invite-only: public sign-up is off in `amplify.jsonc`). Owners are listed in `NABIRA_OWNER_EMAILS`.

```bash
# create an account with a password nobody sees; the owner sets theirs via "Set or reset password" on /owner
printf %s "$(openssl rand -base64 24)" | aws amplifygen3 backend user create --env preview --app nabira --email <email> --email-verified
# local stack (reset emails land in Mailpit: aws amplifygen3 local status shows its URL)
printf %s "$(openssl rand -base64 24)" | aws amplifygen3 local backend user create --email <email> --email-verified
```
Preview owner created 13 Dec 2026 for worlako@inceptionforce.com.

## Keep-alive

On the free plan, a backend with **no use for 7 days is paused**. Judging runs 18 Jan to about 22 Feb 2027. `.github/workflows/keepalive.yml` calls `/api/health` and one showcase tick daily. Set the repository variable `NABIRA_URL` to the production URL.

Also watch **monthly backend compute (BCU-hours)**: `aws amplifygen3 app get --app nabira` → `Database usage`. If the free allowance runs out, the backend is paused until the 1st of the next month. The lazy tick spends compute only while someone is watching. Check usage weekly during judging.

## Troubleshooting

| Symptom | Cause / fix |
|---|---|
| `container_runtime_not_found` | Start Docker Desktop |
| `migration_failed` on `local run` | Fix the named file (if not yet applied) and run `local migration apply` |
| `LocalBackendRefused 403 … only answers requests addressed to localhost…` | Docker: use `host.docker.internal` for `NABIRA_LOCAL_BACKEND_URL` and set `NABIRA_LOCAL_FORCE=true` |
| API returns `internal` | Check the server console for `[api] unhandled`; the real error is logged there |
| Showcase not moving | Nobody is watching (lazy tick), or `sim_running = false`. Check `GET /api/w/showcase` |
| Run stuck in `awaiting_approval` (showcase) | Total above `autoApproveLimit`, or supplier not `approved`. See `recommendation.routeReason` |
| `npm install` ERESOLVE on `@types/node` | Keep `@types/node@^24` (vitest 5 needs ≥ 22) |

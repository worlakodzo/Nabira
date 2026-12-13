# Build log: AWS Agent Toolkit proof

The hackathon requires "proof that the Amplify skill was installed in the AWS Agent Toolkit, and used to build your app." This log records each time the skill shaped the build. Add screenshots to `docs/proof/` as we go.

## Setup

- The AWS Agent Toolkit (`aws agent-toolkit`, AWS CLI 2.43.3) is installed. AWS skills are installed for the coding agent (Claude Code) under `~/.claude/skills/`, including **`aws-amplify`**.
- Install command (as printed by `aws amplifygen3 local init`): `aws agent-toolkit add-skill --skill-name aws-amplify`
- 📸 TODO: screenshot of the agent-toolkit skill list showing `aws-amplify`.

## 13 Dec 2026: foundation

| What the Amplify skill told us | What we did |
|---|---|
| "AWS recommends Gen 3 for every web app"; decide Gen 3 vs Gen 2 first | Chose Gen 3 instead of the Gen 2 the original spec named |
| Gen 3 has **no cron/scheduled jobs, no serverless functions, no WebSockets** (`backend-available.md`) | Designed the **lazy tick** and polling feed instead of a scheduler and realtime |
| Next.js adapter supports 15.5.15+ / 16.2+; `create-next-app` enables Cache Components | Next 16.5.1; turned Cache Components off (every page is live data) |
| `local init --type fullstack`, `local run` boots Postgres + auth in Docker and applies migrations | Used as the dev and test environment; integration tests run against it |
| Migrations: `<timestamp>_<name>.sql` via `local migration create`; every table gets RLS; grants control Data API access | One core migration; RLS on everywhere with **no** grants, so the Data API can't reach our tables |
| Server code reaches Postgres through `@aws-amplifygen3/db-js` (`pgConfig()` with a refreshing password); never a `DATABASE_URL` | `src/server/db.ts` |
| db-js in Docker needs `local: true` and `host.docker.internal` | Production build tested in Docker against the local stack |
| Free plan pauses a backend after 7 idle days, and when monthly BCU-hours run out | Keep-alive workflow; tick only while viewed |
| Bedrock integration + Vercel AI SDK; use inference-profile ids; public routes need rate limits | Phase 3 design ([07-environment.md](07-environment.md)) |

Commands run (from this session):
```
aws amplifygen3 local init --type fullstack --app nabira
aws amplifygen3 local migration create --description "nabira core schema"
aws amplifygen3 local run
```

## 13 Dec 2026: Phase 2 (UI, internal inventory, settings)

| What the Amplify skill told us | What we did |
|---|---|
| Schema changes are new files from `local migration create`; never edit an applied one | Second migration `internal_inventory` (source rename, archive, stock adjustments) applied with `local migration apply` |
| Bedrock: use the official provider client; prefer the Amplify integration role over keys when deployed | Local test with a Bedrock API key in `.env.local` (`npm run ai:smoke`); the deployed app will use the integration role |

Commands run:
```
aws amplifygen3 local migration create --description "internal inventory"
aws amplifygen3 local migration apply
aws amplifygen3 local db query "…"   # set up a mid-run state for screenshots
```

## 13 Dec 2026: first cloud deploy

| What the Amplify skill told us | What we did |
|---|---|
| Check credentials with `app list`, confirm the app name is free with `app get`, deploy to `preview` by default; production only after the owner confirms | Deployed to preview; production waits |
| The upload skips `.gitignore` paths; check nothing secret ships | Verified `.env.local` (Bedrock key), `.secrets/` and `amplify.local.json` are ignored before deploying |
| `deploy` applies `migrations/` to the environment's backend and checks `/health` | 2 migrations applied, backend READY, site answered 200 |

```
aws amplifygen3 app list
aws amplifygen3 deploy --app nabira          # → https://preview-fwz3--nabira.amplify.app
aws amplifygen3 backend info -e preview --app nabira
```

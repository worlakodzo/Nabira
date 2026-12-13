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

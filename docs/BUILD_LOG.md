# Build log: AWS Agent Toolkit proof

The hackathon requires "proof that the Amplify skill was installed in the AWS Agent Toolkit, and used to build your app." This log records each time the skill shaped the build. Add screenshots to `docs/proof/` as we go.

## Setup

- The AWS Agent Toolkit (`aws agent-toolkit`, AWS CLI 2.43.3) is installed. AWS skills are installed for the coding agent (Claude Code) under `~/.claude/skills/`, including **`aws-amplify`**.
- Install command (as printed by `aws amplifygen3 local init`): `aws agent-toolkit add-skill --skill-name aws-amplify`
- Toolkit output saved: [proof/agent-toolkit-installed-skills.json](proof/agent-toolkit-installed-skills.json) (`aws agent-toolkit list-installed-skills`: `aws-amplify` installed for Claude Code at `~/.claude/skills/aws-amplify`).
- 📸 TODO: terminal screenshots of that command and of a deploy, for the submission.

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

## 13 Dec 2026: Phase 3 (Bedrock agents)

| What the Amplify skill told us | What we did |
|---|---|
| Connect Bedrock with `integration connect bedrock`; the app gets least-privilege access through its deployment session policy, no keys | `aws amplifygen3 integration connect bedrock --name nabira_ai --app nabira --env preview` |
| Variables and secrets via `var set` (`--secret` for secrets), effective on the next deploy; `.env.local` isn't deployed | `AI_ENABLED`, `AI_MODEL_ID`, `NABIRA_BEDROCK_API`; `NABIRA_IP_SALT` as a secret |
| Debug a deployed failure from its runtime log before changing code | `aws amplifygen3 logs get` showed `not authorized to perform: bedrock-mantle:CreateInference` → switched the deployed client to InvokeModel with the `us.anthropic.claude-opus-5-5` inference profile (the skill: "use the profile id, not the bare model id") |

## 13 Dec 2026: Phase 4 (CSV, owner sign-in, Zoho)

| What the Amplify skill told us | What we did |
|---|---|
| `backend.auth` in `amplify.jsonc` replaces the defaults whole; `disableSignUp` makes sign-up invite-only; `appName` names the app in emails | `"emailAndPassword": {"enabled": true, "disableSignUp": true, "minPasswordLength": 12}` |
| Create users with a password nobody sees (`backend user create … --email-verified`, password on stdin) and let them set their own via reset | Owner account on preview and locally |
| Server reads the session with `createServerAuth`; a deployed backend is token mode, so the browser client needs `sessionStore: 'cookie'`; inline the backend URL and publishable key via `next.config` `env` | `src/server/owner.ts`, `src/lib/backend.ts`, `next.config.ts` |
| Secrets via `var set --secret` | `NABIRA_ENCRYPTION_KEY` (token encryption) |
| Schema change as a new migration | `sku_unique_per_source` |

```
aws amplifygen3 local migration create --description "sku unique per source"
aws amplifygen3 local backend user create --email … --email-verified
aws amplifygen3 backend user create --env preview --app nabira --email … --email-verified
aws amplifygen3 var set NABIRA_OWNER_EMAILS … -e preview
aws amplifygen3 var set NABIRA_ENCRYPTION_KEY --secret -e preview
aws amplifygen3 deploy --app nabira
```

## 13 Dec 2026: Phase 5 (craft)

| What the Amplify skill told us | What we did |
|---|---|
| `amplify.jsonc` has no headers setting; set security headers (CSP, HSTS, X-Frame-Options) from the framework, and a CSP must allow the backend's URL in `connect-src` | `next.config.ts` `headers()` with a production CSP whose `connect-src` includes the Amplify backend origin |
| Debug deployed issues from evidence | Real-browser e2e (`npm run test:e2e`) run against the preview URL after each deploy |

## 13 Dec 2026: production

| What the Amplify skill told us | What we did |
|---|---|
| Production deploys only with the owner's explicit go-ahead | Owner said "go ahead with production deploy" |
| Connect an existing integration to another environment with the bare form | `aws amplifygen3 integration connect --name nabira_ai --app nabira --env production` |
| Variables are per environment and take effect on deploy; `.env.local` is never deployed | Same variables as preview, fresh secrets |
| Each environment has its own backend branch and database; `deploy` applies `migrations/` and checks `/health` | 3 migrations applied, backend READY, https://nabira.amplify.app answered 200 |

```
aws amplifygen3 deploy -e production --app nabira    # → https://nabira.amplify.app
```

# Nabira

**AI inventory and procurement agents that keep a business stocked, with a human in control of every purchase.**

An **Inventory Agent** watches stock and hands shortages to a **Procurement Agent**. The Procurement Agent sources suppliers, reads their (messy) quotes, negotiates once, routes the purchase for approval, places the purchase order and restocks when goods arrive. A deterministic **Workflow Engine** enforces every rule. Nabira plugs into the inventory system a business already uses (Zoho Inventory first) instead of replacing it.

Built with **AWS Amplify Gen 3** (Next.js hosting + managed Postgres + Amazon Bedrock) for the AWS *Amplify Your Ideas* hackathon. `#commercial-potential`

> The demo business, *Ama Mensah Building Supplies* in Kumasi, and all its suppliers are fictional. Simulated data is labelled in the app.

## Architecture

<p align="center">
  <a href="docs/screenshots/nabira-architecture-diagram.png">
    <img src="docs/screenshots/nabira-architecture-diagram.png" alt="Nabira architecture: browsers reach a Next.js 16 app on AWS Amplify Gen 3 hosting; API route handlers call the deterministic workflow engine, the AI layer (Claude Opus 5.5 on Amazon Bedrock) and the connector layer (internal, CSV, Zoho Inventory); server-side code reaches the Amplify Gen 3 backend's managed Postgres and invite-only owner auth." width="620">
  </a>
</p>

- **Presentation:** Next.js 16 on Amplify Gen 3 hosting (free Basic plan). Every open page polls `POST /tick` and `GET /events?after=…`. Amplify Gen 3 has no cron jobs or WebSockets, so open pages drive time forward (the "lazy tick").
- **Business logic:** a deterministic workflow engine runs the Consumption Simulator, Inventory Agent and Procurement Agent. It owns every number and decision: reorder checks, quantities, ranking, negotiation outcome, approval policy and purchase orders.
- **AI layer:** Claude Opus 5.5 on Amazon Bedrock, through the Amplify Bedrock integration role (no API keys). It reads supplier quotes into a strict schema, words the negotiation, explains recommendations and answers "Try it" questions with read-only tools. Each job has a fallback, and the engine's AI calls are capped per hour.
- **Connectors:** internal inventory (default), CSV import and Zoho Inventory (owner OAuth, encrypted tokens), all behind one interface.
- **Backend:** Amplify Gen 3 managed Postgres, reached only by server code. Row-level security is on, with no public grants. Owner sign-in is invite-only.

Details: [docs/02-architecture.md](docs/02-architecture.md).

## Quick start

```bash
nvm use                    # Node 24
npm install
aws amplifygen3 local run  # Postgres + auth in Docker, migrations, then the dev server
# open http://localhost:3000
```

```bash
npm test                   # unit tests (domain, CSV, Zoho client with a fake Zoho)
npm run test:integration   # engine, CSV and Zoho connector against the local Postgres
npm run test:e2e           # real-browser smoke test (uses your installed Chrome)
```

**Live app:** https://nabira.amplify.app · preview: https://preview-fwz3--nabira.amplify.app

Docker production test, deploy, and troubleshooting: [docs/10-runbook.md](docs/10-runbook.md).

## Documentation

Start at [docs/README.md](docs/README.md): product, architecture, domain rules, data model, **API with payloads**, scenarios, environment variables, integrations, UI, runbook and plan.

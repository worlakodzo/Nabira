# Nabira

**AI inventory and procurement agents that keep a business stocked, with a human in control of every purchase.**

An **Inventory Agent** watches stock and hands shortages to a **Procurement Agent**. The Procurement Agent sources suppliers, reads their (messy) quotes, negotiates once, routes the purchase for approval, places the purchase order and restocks when goods arrive. Nabira has its own inventory and can also take items from a CSV or Zoho Inventory.

**How the agents run:** both agents are deterministic workflows executed by Nabira's engine, which makes every decision (quantities, ranking, negotiation outcome, approvals, orders). **Claude Opus 5.5 on Amazon Bedrock** does the language work at four points: reading suppliers' replies, wording the negotiation message, explaining the recommendation, and answering questions in "Try it". Details: [docs/02-architecture.md](docs/02-architecture.md#agents-code-and-ai).

Built with **AWS Amplify Gen 3** (Next.js hosting + managed Postgres + Amazon Bedrock) for the AWS *Amplify Your Ideas* hackathon. `#commercial-potential`

## Architecture

<p align="center">
  <a href="docs/screenshots/nabira-architecture-diagram.png">
    <img src="docs/screenshots/nabira-architecture-diagram.png" alt="Nabira architecture: browsers reach a Next.js 16 app on AWS Amplify Gen 3 hosting; API route handlers call the deterministic workflow engine, the AI layer (Claude Opus 5.5 on Amazon Bedrock) and the connector layer (internal, CSV, Zoho Inventory); server-side code reaches the Amplify Gen 3 backend's managed Postgres and invite-only owner auth." width="620">
  </a>
</p>

- **Presentation:** Next.js 16 on Amplify Gen 3 hosting (free Basic plan). Every open page sends `POST /tick` every 2.5 s; the Live page also polls `GET /events?after=…` for the canvas and feed. Amplify Gen 3 has no cron jobs or WebSockets, so open pages drive time forward (the "lazy tick").
- **Business logic:** the deterministic workflow engine runs every step of the Consumption Simulator, the Inventory Agent and the Procurement Agent. It owns every number and decision: reorder checks, quantities, ranking, the negotiation outcome, approval routing and purchase orders. The Inventory Agent's workflow uses no AI.
- **AI layer:** Claude Opus 5.5 on Amazon Bedrock, through the Amplify Bedrock integration role (no API keys), used at four points: (1) reading each supplier reply into a strict schema, falling back to a rules parser; (2) wording the negotiation message, falling back to a template; (3) the recommendation note on the run page, hidden if AI is unavailable; (4) "Try it" chat with five read-only tools. Uses 1–2 are capped per world per hour; 3–4 are rate-limited per visitor.
- **Connectors:** internal inventory (default), CSV import (sandboxes) and Zoho Inventory (showcase, owner OAuth, encrypted tokens). They are separate modules that write into the same item and supplier tables; there is no shared connector interface type yet. The Zoho connector is tested against a fake Zoho and not yet connected to a real org.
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

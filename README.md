# Nabira

**AI inventory and procurement agents that keep a business stocked, with a human in control of every purchase.**

An **Inventory Agent** watches stock and hands shortages to a **Procurement Agent**. The Procurement Agent sources suppliers, reads their (messy) quotes, negotiates once, routes the purchase for approval, places the purchase order and restocks when goods arrive. A deterministic **Workflow Engine** enforces every rule. Nabira plugs into the inventory system a business already uses (Zoho Inventory first) instead of replacing it.

Built with **AWS Amplify Gen 3** (Next.js hosting + managed Postgres + Amazon Bedrock) for the AWS *Amplify Your Ideas* hackathon. `#commercial-potential`

> The demo business, *Ama Mensah Building Supplies* in Kumasi, and all its suppliers are fictional. Simulated data is labelled in the app.

## Quick start

```bash
nvm use                    # Node 24
npm install
aws amplifygen3 local run  # Postgres + auth in Docker, migrations, then the dev server
# open http://localhost:3000
```

```bash
npm test                   # domain unit tests
npm run test:integration   # engine against the local Postgres
```

Docker production test, deploy, and troubleshooting: [docs/10-runbook.md](docs/10-runbook.md).

## Documentation

Start at [docs/README.md](docs/README.md): product, architecture, domain rules, data model, **API with payloads**, scenarios, environment variables, integrations, UI, runbook and plan.

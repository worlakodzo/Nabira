# Nabira documentation

Nabira is an AI-assisted procurement layer. An **Inventory Agent** watches stock, hands shortages to a **Procurement Agent**, and the Procurement Agent sources suppliers, reads their quotes, negotiates once, asks for approval and places the purchase order. Both agents are deterministic workflows run by Nabira's **workflow engine**, which makes every decision. **Claude Opus 5.5 on Amazon Bedrock** reads supplier replies, words the negotiation, explains recommendations and answers questions ([02-architecture.md](02-architecture.md#agents-code-and-ai)). A human stays in control of spending.

These documents describe the code as built and were last checked against it on 13 Dec 2026. Anything not built is labelled "Not built" or "Planned".

It is our entry for the AWS **"Amplify Your Ideas"** hackathon (due **15 Jan 2027, 11:59 PM PST**, category `#commercial-potential`). It is also a working prototype of the agent flow we want in InceptionForce.

| # | Document | Read it for |
|---|---|---|
| 01 | [01-product.md](01-product.md) | Who it's for, the story, how it maps to the judging criteria, decisions vs the original spec |
| 02 | [02-architecture.md](02-architecture.md) | Stack, modules, worlds, the lazy tick, security model |
| 03 | [03-domain.md](03-domain.md) | State machine, formulas, scoring, negotiation, approval policy, simulator |
| 04 | [04-data-model.md](04-data-model.md) | Every table and column, and the access model |
| 05 | [05-api.md](05-api.md) | Every endpoint with request and response payloads, error codes, event kinds |
| 06 | [06-scenarios.md](06-scenarios.md) | Scenarios with exact expected numbers and events (the acceptance tests) |
| 07 | [07-environment.md](07-environment.md) | Every environment variable and secret |
| 08 | [08-integrations.md](08-integrations.md) | How connectors work, Zoho Inventory, CSV |
| 09 | [09-ui.md](09-ui.md) | Every page as built, live canvas, design tokens |
| 10 | [10-runbook.md](10-runbook.md) | Run locally, test, Docker, deploy, keep-alive, troubleshooting |
| 11 | [11-plan.md](11-plan.md) | Phases, status, risks, submission checklist |
| — | [BUILD_LOG.md](BUILD_LOG.md) | Proof that the AWS Agent Toolkit Amplify skill was used (a submission requirement); a dated log, so early entries describe plans that later changed |

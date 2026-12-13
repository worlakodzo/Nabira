# 01 · Product

## The user

**Ama runs a building-materials shop in Kumasi, Ghana.** She sells cement, iron rods, roofing sheets, PVC pipes, paint and nails. She keeps stock in an inventory system (Zoho Inventory, or a spreadsheet). Two things cost her money every month:

1. **Stock-outs.** She notices cement is low only when a customer is turned away.
2. **Slow, manual buying.** Getting prices means calling or WhatsApp-ing three suppliers, then comparing replies in different formats ("@ 90 cedis", "GH₵90.00/bag", "can do 120, delivery Thurs") in her head.

Nabira keeps her existing system (or gives her its own inventory) and adds two agents that do this work. They never spend money without the approval policy or Ama saying yes.

**What "agent" means here:** each agent is a deterministic workflow run by Nabira's engine. Claude (Opus 5.5 on Amazon Bedrock) handles the language work at four points: reading suppliers' replies, wording the negotiation message, explaining the recommendation, and answering questions. It never decides a number, a supplier or a purchase. The exact split is in [02-architecture.md](02-architecture.md#agents-code-and-ai).

> Ama Mensah Building Supplies and all suppliers in the demo are fictional. All demo data is labelled *simulated* in the UI.

## The one-sentence pitch

*Your inventory system already knows what you have. Nabira's agents notice what's running out, get the quotes, negotiate, and hand you one button: approve.*

## What a judge sees in the first 10 seconds

The home page is **Live**: the shop already running. Simulated sales drain stock, the Inventory Agent flags cement at its reorder point, the handoff travels to the Procurement Agent, RFQs fan out to suppliers, quotes come back, one negotiation round saves money, the policy approves, a PO is created and stock refills. No sign-up, no button to press first.

Then **"Run your own"** gives them a private sandbox where *they* are the approver.

## Hackathon fit

| Requirement | How we meet it |
|---|---|
| Built with the new AWS Amplify, free tier | Amplify Gen 3: hosting, managed Postgres backend, auth and the Bedrock integration, on the free Basic plan. Live at https://nabira.amplify.app |
| Agent Toolkit proof | Amplify skill installed through the AWS Agent Toolkit and used throughout; see [BUILD_LOG.md](BUILD_LOG.md) |
| Live at a public URL during judging | Lazy tick + daily keep-alive ping so the free-plan backend never idles out ([10-runbook.md](10-runbook.md#keep-alive)) |
| Repo + README | This repo; root README links here |
| Demo video < 3 min, article 500+ words | Drafted (kept outside this repo) |
| One category tag | `#commercial-potential` |

### Scoring criteria → what earns the points

| Criterion (25% each) | Our answer |
|---|---|
| **Innovation**: fresh idea, creative use of Amplify and AWS | Two workflow agents with a typed handoff; Claude on Bedrock **reads messy supplier replies** into a validated schema and words **one bounded negotiation** (the price outcome is calculated by the engine against simulated suppliers' hidden floors); a "lazy tick" that runs a live simulation on a platform without cron |
| **Craft**: clean UI, reliable at its URL, good repo and README | Deterministic engine; 55 unit, 18 integration and 12 real-browser e2e checks; every step persisted and visible on the run page; Simulated labels on demo data; Docker test; runbook |
| **Usefulness**: real user, real problem | Ama's stock-outs and quote-chasing; KPIs show lost sales avoided and money saved through negotiation |
| **Storytelling**: article and video | The live canvas *is* the video; the "aha" was the lazy tick (Amplify Gen 3 has no cron) |

## Scope

**Built:** Inventory Agent, Procurement Agent, workflow engine, consumption simulator, internal inventory, supplier directory, RFQs and quotes, negotiation, approval (policy and human, three modes), purchase orders, goods receipt, event timeline and live canvas, CSV import, Zoho Inventory connector (built and tested against a fake Zoho; not yet connected to a real Zoho org), owner sign-in, agent chat ("Try it").

**Not built:** a replay/scrubber for past events, supplier stock that changes with orders (supplier quantities are fixed), editing the showcase's settings in the app.

**Out:** a full ERP, accounting, warehouse management, real supplier email/WhatsApp, payments, user accounts for visitors.

## Decisions vs the original spec

The original spec (`implementation-doc.md`, no longer in this repo) set the business rules. Where the build differs from it, these changes were agreed on 13 Dec 2026:

| Original | Now | Why |
|---|---|---|
| Amplify Gen 2, Amplify Data, Amplify Functions | **Amplify Gen 3** (Next.js on Amplify hosting, managed Postgres, Bedrock integration) | The hackathon is for "the new AWS Amplify"; Gen 3 is what AWS recommends for new apps |
| React + Vite | **Next.js 16 App Router** | Gen 3 has no serverless functions; server code lives in route handlers |
| DynamoDB models | **Postgres** with migrations; RLS on, no browser grants | Transitions and the audit trail suit SQL; nothing reaches the DB except our server |
| Server scheduler | **Lazy tick** (viewers' pages advance the clock, at most once per interval) | Gen 3 has no cron or background jobs |
| Realtime timeline | **Polling** with an event cursor (2.5 s) | Gen 3 has no WebSockets; same approach as InceptionForce's Live page |
| Organization/tenant model + Cognito | **Worlds**: one public showcase, plus a private sandbox per visitor (cookie, 24 h) | Judges won't create accounts. Owner sign-in is needed only to connect Zoho |
| AI only explains | AI also **reads quotes** and **words the negotiation message** (RFQs and supplier replies stay templates); numbers and decisions stay deterministic | Gives the agents real language work without letting a model decide or spend money |
| — | **Approval policy** (auto-approve up to a limit) | Lets the showcase finish cycles unattended; sandboxes default to "always ask a human" |
| — | **Negotiation round** | The visible "agent" moment; the savings show up in the KPIs |
| — | **CSV connector** | Judges can try their own inventory in a sandbox |
| Settings page | A **Settings dialog** (left-nav sections, like InceptionForce's settings modals): inventory source, approvals, procurement, receiving, simulation | One place for every policy; easy to extend |
| Zoho as the main inventory | **Internal inventory is the default** (add items, adjust stock, receive goods). CSV (sandbox, via Settings) and Zoho Inventory (showcase, owner only) are optional sources | The app must work on its own; Zoho needs an owner account. (Zoho turned out to have a forever-free plan after its trial, so a live connection is possible too.) |
| Approval limit only | **Three human-in-the-loop modes**: always ask, ask above a threshold, fully autonomous, plus a per-purchase maximum and a daily spend cap | "Autonomous within budget", a guardrail real businesses ask for |

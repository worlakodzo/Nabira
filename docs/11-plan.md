# 11 · Plan

**Deadline:** 15 Jan 2027, 11:59 PM PST. **Our target:** submit on **14 Jan**.
Judging: Gate 1 week of 18 Jan · Gate 2 week of 25 Jan · finalist revisions week of 1 Feb · Gate 3 week of 8 Feb · winners week of 22 Feb.

| Phase | Dates | Deliverable | Status |
|---|---|---|---|
| **0 · Foundation** | 13–15 Dec | Repo, Gen 3 app, local stack, docs, **public preview URL**, Bedrock access, Zoho dev account, Agent Toolkit proof | 🟡 local done; cloud deploy waits on AWS credentials |
| **1 · Domain engine** | 15–20 Dec | Schema, state machine, calculations, scoring, negotiation, policy, lazy tick, worlds, HTTP API, tests | ✅ done 13 Dec (36 unit + 11 integration tests) |
| **2 · Live + Agents UI** | 15–27 Dec | Shell, Live canvas (GitHub-style nodes, matrix fan-out, run strip), Agents list and detail, Inventory, Purchasing, Suppliers pages | ⏳ next |
| **3 · Real agents** | 27 Dec–3 Jan | Bedrock: quote parsing, RFQ and negotiation wording, explanations, Try-it chat with read-only tools, rate limits | ⏳ |
| **4 · Integrations** | 3–8 Jan | Owner sign-in, Zoho OAuth + sync + draft PO, CSV import, Integrations page | ⏳ |
| **5 · Craft** | 8–12 Jan | Empty, loading and error states, mobile, replay bar, README, keep-alive, security pass, performance | ⏳ |
| **6 · Story** | 12–14 Jan | Video < 3 min, article ≥ 500 words, tag, submit | ⏳ |
| Finalist week | ~1 Feb | Act on judge feedback | |

**Cut order if late:** replay bar → CSV import → negotiation wording by AI (keep the templates) → Zoho vendor sync (keep items + PO).

## Risks

| Risk | Mitigation |
|---|---|
| Free-plan backend compute (BCU-hours) runs out mid-judging → paused until next month | Lazy tick only while viewed; measure in Phase 0/5; check weekly |
| 7-day idle pause | Daily keep-alive workflow |
| Zoho OAuth, scopes or plan limits eat days | Phase 4 is after the demo already works without Zoho; draft PO only |
| Bedrock cost or abuse on public routes | AI is optional for the flow; cache explanations; per-IP-hash rate limits |
| AI misreads a quote | zod validation + sanity checks; rules fallback; `parsed_by` shown in the UI |
| Judges confused by simulated data | "Simulated" labels everywhere; About panel; video explains it |

## Submission checklist

- [ ] Public URL live (Amplify Gen 3, free tier), and checked from a phone
- [ ] Agent Toolkit proof: [BUILD_LOG.md](BUILD_LOG.md) + screenshots
- [ ] GitHub repo public, README with run steps
- [ ] Video < 3 min: problem (Ama) → Live page → sandbox approval → Zoho draft PO appears → savings KPI
- [ ] Article ≥ 500 words: overview, why it matters, the "aha" (the lazy tick), a tip/resource, what we learned and would change, **cost to run**
- [ ] Category tag `#commercial-potential`
- [ ] Keep-alive enabled; BCU usage checked
- [ ] Original, unpublished work (new repo, no InceptionForce code copied)

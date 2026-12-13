# 11 · Plan

**Deadline:** 15 Jan 2027, 11:59 PM PST. **Our target:** submit on **14 Jan**.
Judging: Gate 1 week of 18 Jan · Gate 2 week of 25 Jan · finalist revisions week of 1 Feb · Gate 3 week of 8 Feb · winners week of 22 Feb.

| Phase | Dates | Deliverable | Status |
|---|---|---|---|
| **0 · Foundation** | 13–15 Dec | Repo, Gen 3 app, local stack, docs, **public preview URL**, Bedrock access, Zoho dev account, Agent Toolkit proof | ✅ preview live 13 Dec: https://preview-fwz3--nabira.amplify.app (us-east-1). Open: GitHub repo, production deploy, keep-alive variable |
| **1 · Domain engine** | 15–20 Dec | Schema, state machine, calculations, scoring, negotiation, policy, lazy tick, worlds, HTTP API, tests | ✅ done 13 Dec (36 unit + 11 integration tests) |
| **2 · Live + Agents UI** | 15–27 Dec | Shell, Live canvas (GitHub-style nodes, matrix fan-out, run strip), Agents list and detail, Inventory (internal CRUD), Purchasing + run detail, Suppliers, Integrations, Settings dialog (source, human-in-the-loop modes, spend cap) | ✅ done 13 Dec (41 unit + 13 integration tests; screenshots checked) |
| **3 · Real agents** | 14 Dec–3 Jan | Bedrock (Claude Opus 5.5, key verified 13 Dec): quote parsing with structured output, RFQ and negotiation wording, explanations, Try-it chat with read-only tools, rate limits | ⏳ next |
| **4 · Integrations** | 3–8 Jan | Owner sign-in, Zoho OAuth + sync + draft PO (**start the 14-day Zoho trial on ~3 Jan**), CSV import | ⏳ |
| **5 · Craft** | 8–12 Jan | Empty, loading and error states, mobile, replay bar, README, keep-alive, security pass, performance | ⏳ |
| **6 · Story** | 12–14 Jan | Video < 3 min, article ≥ 500 words, tag, submit | ⏳ |
| Finalist week | ~1 Feb | Act on judge feedback | |

**Cut order if late:** replay bar → CSV import → negotiation wording by AI (keep the templates) → Zoho vendor sync (keep items + PO).

## Risks

| Risk | Mitigation |
|---|---|
| Free-plan backend compute (BCU-hours) runs out mid-judging → paused until next month | Lazy tick only while viewed; measure in Phase 0/5; check weekly |
| 7-day idle pause | Daily keep-alive workflow |
| Zoho OAuth, scopes or plan limits eat days; **trial is only 14 days** | Internal inventory is the default, so nothing depends on Zoho; start the trial ~3 Jan; ERPNext as the backup connector |
| Anyone can create unlimited sandboxes on the public URL (database storage, compute) | Phase 5: rate-limit `POST /api/sandbox` per IP hash; sandboxes already expire after 24 h |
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

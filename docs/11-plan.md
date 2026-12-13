# 11 · Plan

**Deadline:** 15 Jan 2027, 11:59 PM PST. **Our target:** submit on **14 Jan**.
Judging: Gate 1 week of 18 Jan · Gate 2 week of 25 Jan · finalist revisions week of 1 Feb · Gate 3 week of 8 Feb · winners week of 22 Feb.

| Phase | Dates | Deliverable | Status |
|---|---|---|---|
| **0 · Foundation** | 13–15 Dec | Repo, Gen 3 app, local stack, docs, **public preview URL**, Bedrock access, Zoho dev account, Agent Toolkit proof | ✅ preview live 13 Dec: https://preview-fwz3--nabira.amplify.app (us-east-1). Open: GitHub repo, production deploy, keep-alive variable |
| **1 · Domain engine** | 15–20 Dec | Schema, state machine, calculations, scoring, negotiation, policy, lazy tick, worlds, HTTP API, tests | ✅ done 13 Dec (36 unit + 11 integration tests) |
| **2 · Live + Agents UI** | 15–27 Dec | Shell, Live canvas (GitHub-style nodes, matrix fan-out, run strip), Agents list and detail, Inventory (internal CRUD), Purchasing + run detail, Suppliers, Integrations, Settings dialog (source, human-in-the-loop modes, spend cap) | ✅ done 13 Dec (41 unit + 13 integration tests; screenshots checked) |
| **3 · Real agents** | 14 Dec–3 Jan | Bedrock (Claude Opus 5.5): quote reading with structured output, negotiation wording, recommendation notes, Try-it chat with read-only tools, rate limits (chat, explain, sandbox creation) | ✅ done 13 Dec, live on preview (InvokeModel endpoint) |
| **4 · Integrations** | 3–8 Jan | Owner sign-in, Zoho OAuth + sync + PO, CSV import | ✅ built 13 Dec (fake-Zoho tests pass); **owner to do:** Zoho org + API client, then connect from `/owner` |
| **5 · Craft** | 8–12 Jan | Error states, How-this-works, security headers + CSP, AI budget, real-browser e2e suite, theme | ✅ core done 13 Dec (e2e 12/12 on preview). Remaining: replay bar (optional), keep-alive variable, README screenshots, production deploy |
| **6 · Story** | 12–14 Jan | Video < 3 min, article ≥ 500 words, tag, submit | ⏳ |
| Finalist week | ~1 Feb | Act on judge feedback | |

**Cut order if late:** replay bar → CSV import → negotiation wording by AI (keep the templates) → Zoho vendor sync (keep items + PO).

## Risks

| Risk | Mitigation |
|---|---|
| Free-plan backend compute (BCU-hours) runs out mid-judging → paused until next month | Lazy tick only while viewed; measure in Phase 0/5; check weekly |
| 7-day idle pause | Daily keep-alive workflow |
| Zoho details the docs leave open (stock field, PO numbering/status) | Code handles both forms; verify on a real org before connecting the showcase. Zoho has a forever-free plan, so the connection can stay live through judging |
| Anyone can create unlimited sandboxes on the public URL (database storage, compute) | ✅ 10 per IP hash per hour; sandboxes expire after 24 h |
| Bedrock cost or abuse on public routes | AI is optional for the flow; cache explanations; per-IP-hash rate limits |
| AI misreads a quote | zod validation + sanity checks; rules fallback; `parsed_by` shown in the UI |
| Judges confused by simulated data | "Simulated" labels everywhere; About panel; video explains it |

## Submission checklist

- [x] Public URL live: **https://nabira.amplify.app** (Amplify Gen 3, production, 13 Dec 2026); e2e 12/12. Still: check from a phone
- [ ] Agent Toolkit proof: [BUILD_LOG.md](BUILD_LOG.md) + screenshots
- [ ] GitHub repo public, README with run steps
- [ ] Video < 3 min: problem (Ama) → Live page → sandbox approval → Zoho draft PO appears → savings KPI
- [ ] Article ≥ 500 words: overview, why it matters, the "aha" (the lazy tick), a tip/resource, what we learned and would change, **cost to run**
- [ ] Category tag `#commercial-potential`
- [ ] Keep-alive enabled; BCU usage checked
- [ ] Original, unpublished work (new repo, no InceptionForce code copied)

# 06 · Scenarios

Each scenario lists its setup, its steps and the exact expected outcome. **Automated** ones are in `src/domain/domain.test.ts` (unit) or `src/server/engine/engine.int.test.ts` (integration, against the local Postgres).

## S1 · Cement replenishment, the reference cycle ✅ automated

**Setup:** a sandbox; CEM-001 at 100 bags, reorder 40, target 120, 15 per sale; sandbox settings (limit 0 = human approves, no auto-receive).

| Step | Action | Expected |
|---|---|---|
| 1 | Sell cement once | 85 bags, no run |
| 2 | Sell again | 70, no run |
| 3 | Sell again | 55, no run |
| 4 | Sell again | **40, run #1 created**, state `low_stock_detected`, request quantity **80** |
| 5 | Sell 5 more while run #1 is active | still **one** run (duplicate prevention) |
| 6 | Advance | `handoff` → 4 suppliers found → 4 RFQs → 4 replies → 4 quotes parsed |
| 7 | Ranking (best value 0.5/0.3/0.2, need 80) | Northern Star **excluded** (only 50). Scores: **Suame 0.959**, Adum 0.799, Tema 0.770 |
| 8 | Negotiation | Suame isn't cheapest (Tema at 90) → ask; Suame answers **94** (halfway between 98 and 90; floor 93) |
| 9 | Re-rank | Suame 0.979; total **GHS 7,520**; savings **GHS 320** |
| 10 | Approval route | `human` ("Every purchase needs a human approver"); the run waits indefinitely; **no PO** |
| 11 | Approve | one approval record (`visitor`); a second approve returns **409** |
| 12 | Advance | **PO-0001**: 80 × 94 = 7,520, status `issued` |
| 13 | Advance without receipt | stays `awaiting_goods_receipt`; stock still 40 |
| 14 | Confirm receipt | `goods_received` → `inventory_updated` → `completed`; **stock 120** |
| 15 | Events | all 17 kinds present: consumption … run_completed |
| 16 | Stats | runs_started 1, runs_completed 1, pos_created 1, spend 7520, savings 320 |

Expected Live feed (abridged):
```
Consumption Simulator · Sold 15 bags of Portland cement…            100 → 85
…
Inventory Agent       · Portland cement… is at 40 bags (reorder point 40)
Inventory Agent       · Replenishment request: 80 bags of Portland cement…
Procurement Agent     · Found 4 suppliers that stock Portland cement…
Procurement Agent     · RFQ-0001-01 sent to Adum Hardware Hub   (×4)
Supplier              · Suame Cement Depot replied               (×4)
Procurement Agent     · Read Suame Cement Depot's quote: GHS 98.00/unit, up to 200 bags, 2 days   (×4)
Procurement Agent     · Compared 4 quotes — Suame Cement Depot ranks first (best overall value)
Procurement Agent     · Asked Suame Cement Depot to improve on GHS 98.00 (competing offer GHS 90.00)
Supplier              · Suame Cement Depot came down to GHS 94.00 (was 98.00) — saves GHS 320.00
Procurement Agent     · Approval needed: GHS 7,520.00 to Suame Cement Depot for 80 bags
Person                · Approved by you
Procurement Agent     · PO-0001 created: 80 bags from Suame Cement Depot, GHS 7,520.00
ERP                   · PO-0001 sent to Suame Cement Depot — delivery in 2 days
Person                · You confirmed 80 bags received from Suame Cement Depot
Inventory Agent       · Portland cement…: 40 → 120 bags
Workflow Engine       · Run #1 complete — Portland cement… restocked
```

## S2 · Rejection ✅ automated
Cement at 40 → run reaches approval → **reject** with a reason → run `rejected`; **no PO** is ever created. Cement is still at 40, but the **re-raise cooldown** (120 s) stops an immediate new run; once it passes, the Inventory Agent opens run #2.

## S3 · Request changes ✅ automated
At approval, request changes with `lowest_price` → the run goes back to `evaluating_quotations`, re-ranks, **Tema Builders Wholesale** wins (GHS 90), and it returns to approval. It doesn't negotiate a second time.

## S4 · Showcase autopilot ✅ automated
Settings `autoApproveLimit 20000`, `autoReceive true` → the cement run completes with no human input. The approval row is `decided_by = policy:auto`.

## S5 · Concurrent viewers ✅ automated
5 simultaneous `tick` calls within one interval → exactly **1** tick.

## S6 · Over the limit (manual check)
Showcase settings, but a purchase above GHS 20,000 (for example, raise cement's target to 400 in a sandbox with limit 20000): route = `human`, and the `approval_requested` detail explains it exceeds the limit. The showcase never waits forever, because every seeded showcase purchase is under the limit.

## S7 · No supplier can fulfil (manual check)
Target 500 bags (need 460; the biggest offer is 200) → `no_eligible_quote` error event → run `failed`. The item stays `low`; after the re-raise cooldown the Inventory Agent tries again (still failing until the target or the supplier offers change). Phase 2 adds a "Retry now" action.

## S8 · Unreadable quote (manual check; no seeded supplier sends one)
A persona that replies with no price → `quote_unreadable` warning; ranking continues with the readable quotes.

## S9 · Stock-out (manual check)
Pause procurement (reject every run) and keep selling: stock reaches 0; the next sale emits `stockout` ("Lost sale …") and `stats.lost_sales` increases.

## S10 · Sandbox isolation ✅ checked with curl
A sandbox id used without its cookie → **403** `forbidden`. A write to `showcase` → **403** `showcase_read_only`.

## S11 · Zoho connected ✅ automated with a fake Zoho (`zoho.int.test.ts`); live check pending a Zoho org
The owner connects a Zoho org → items arrive with `source = zoho`, `raw` populated, and a "Live · Zoho" badge. The simulator lowers only `available_qty`; `source_qty` matches Zoho. Approval → a **draft** PO appears in Zoho with the same PO number in the reference field. Receipt in Nabira doesn't change Zoho stock.

## S12 · CSV import ✅ unit-tested parser + checked over HTTP
Upload the template plus a bad row and a cost-less row → 4 imported, bad SKU reported on its line, 6 simulated offers created (CEM-001 reuses existing cement suppliers), NOCOST reported unsourceable, CSV becomes active. Re-import without two rows → 2 updated, 2 archived. A file without `sku` → 422 with the reason. Disconnect → back to internal.

## S17 · Owner only ✅ checked locally and on preview
Public `sign-up/email` → `EMAIL_PASSWORD_SIGN_UP_DISABLED`. Without a session, `POST /api/integrations/zoho/sync` → 401 `owner_only`; with the owner's session it reaches the Zoho checks.

## S13 · Add an internal item ✅ automated
Sandbox, autonomous mode. Add `TILE-30` (20 boxes, reorder 8, target 40, cost 55) → 3 simulated offers are created. Removing 50 → **409** (only 20 in stock). Adjust −15 "damaged" → 5 boxes → run for **35** boxes → auto-approved by policy → received → **40** boxes.

## S14 · Daily spend cap ✅ automated
Autonomous mode, `dailySpendCap` 5,000. The cement purchase (GHS 7,520) routes to a **person**; the reason names the daily cap.

## S15 · Inventory source guard (checked with curl)
`PATCH settings.inventorySource = "zoho_inventory"` without a connection → **409** "Connect Zoho Inventory first". With active runs → **409** "Finish or reject the active replenishment runs first".

## S16 · Human-in-the-loop modes (manual, Settings dialog)
Sandbox → Settings → Approvals:
- *Always ask a person*: every run waits in Purchasing → Approvals.
- *Ask above a threshold* (e.g. 5,000): cement (7,520) waits; nails (~1,000) auto-approve after the pause.
- *Fully autonomous* with a max of 8,000: cement auto-approves; a 10,000 purchase waits.

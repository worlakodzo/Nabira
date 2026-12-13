# 03 · Domain rules

> Last verified against the code: 13 Dec 2026.

Everything here is deterministic and lives in `src/domain` (pure) and `src/server/engine/engine.ts` (persistence). **The AI never decides a number, a ranking or an approval.** The Inventory Agent's workflow uses no AI at all; the Procurement Agent's uses Claude only to read supplier replies and word the negotiation message ([02-architecture.md](02-architecture.md#agents-code-and-ai)).

## Workflow states

`src/domain/stateMachine.ts` is the source of truth. Any transition not listed throws `InvalidTransitionError`.

| State | Next | Who moves it | Notes |
|---|---|---|---|
| `low_stock_detected` | `replenishment_requested` | Inventory Agent | Created when `available ≤ reorder point` and no active run exists |
| `replenishment_requested` | `sourcing_suppliers` | Procurement Agent | The handoff; carries the request payload below |
| `sourcing_suppliers` | `rfqs_generated`, `failed` | Procurement Agent | Fails if no supplier stocks the SKU |
| `rfqs_generated` | `quotations_received` | Procurement Agent | One RFQ per candidate supplier |
| `quotations_received` | `evaluating_quotations` | Procurement Agent | Simulated suppliers reply in their own style |
| `evaluating_quotations` | `negotiating`, `awaiting_approval`, `failed` | Procurement Agent | Parse → rank → maybe negotiate. Fails if nobody can fulfil |
| `negotiating` | `evaluating_quotations` | Procurement Agent | One round only, then re-rank |
| `awaiting_approval` | `approved`, `rejected`, `evaluating_quotations` | Policy or person | "Request changes" goes back to evaluation with a new strategy |
| `approved` | `purchase_order_created` | Procurement Agent | Re-validates: approval record exists, supplier can still fulfil |
| `purchase_order_created` | `awaiting_goods_receipt` | ERP | PO issued; expected date = now + lead days × `simDaySeconds` |
| `awaiting_goods_receipt` | `goods_received` | Person or simulated clerk | Never automatic in sandboxes |
| `goods_received` | `inventory_updated` | Inventory Agent | Adds the received quantity |
| `inventory_updated` | `completed` | Workflow Engine | |
| `completed`, `rejected`, `failed`, `cancelled` | — | | Terminal |

Run `status` follows the state: `active`, or the terminal state's name. Every transition is written to `run_transitions`.

**Retries:** a step that throws is rolled back (savepoint) and retried with backoff (2 s × attempt). After 3 failures the run moves to `failed`, with the error message recorded and a `run_failed` event.

**Re-raise cooldown:** after a run ends `rejected` or `failed`, the Inventory Agent waits `reraiseCooldownSeconds` before opening a new run for that item. Without it, a rejected item still below its reorder point would be re-requested on the very next tick.

**Duplicate prevention:** a unique partial index `runs(item_id) where status = 'active'` makes a second active run for the same item impossible, even under concurrency.

## Inventory Agent

```
needsReplenishment   = available_qty ≤ reorder_point
replenishment qty    = max(0, target_level − available_qty)
stock status         = out (≤0) | replenishing (active run) | low (≤ reorder) | healthy
days of cover        = available / consumed-per-simulated-day
```

Handoff payload (`runs.request`):

```json
{
  "item_id": "6f0c…",
  "item_name": "Portland cement 42.5R, 50kg bag",
  "sku": "CEM-001",
  "unit": "bags",
  "current_quantity": 40,
  "reorder_point": 40,
  "target_quantity": 120,
  "recommended_purchase_quantity": 80,
  "source": "inventory_agent",
  "status": "pending_procurement",
  "detected_at": "2026-12-13T10:00:04.120Z"
}
```

## Procurement Agent

### Supplier discovery
Every supplier with an offer for the SKU whose status is not `blocked`. `on_hold` suppliers are quoted but always need a human approver.

### Quote reading
(See "Where the AI works" for the AI side.) Each simulated supplier replies in a different style (`src/domain/suppliers.ts`):

| Tone | Example |
|---|---|
| `formal` | "…pleased to quote GHS 95.00 per unit… Delivery: within 3 working days…" |
| `whatsapp` | "Hi boss 👋 … We fit supply 200 bags @ 98 cedis each. Delivery 2 days." |
| `brief` | "Avail qty: 120 / Unit price: GH₵90.00 / Lead time: 5d" |

The agent extracts `{unitPrice, availableQty, leadDays, terms}`:
1. **AI parser** (Claude Opus 5.5 on Bedrock): structured output validated with zod; used only if complete, positive and in GHS, and only while the world's hourly AI budget lasts.
2. **Rules parser** (`quoteParser.ts`): the fallback. It's tested against every seeded supplier style.
3. If both fail, the quote is marked unreadable and left out of the comparison, with a warning event.

`quotes.parsed_by` records which one was used, and the UI shows it.

### Supplier scoring

Only suppliers that can fulfil the **whole** quantity are ranked. The others are shown with the reason they were excluded.

| Component | Formula |
|---|---|
| price | cheapest eligible total ÷ this total |
| delivery | fastest eligible lead ÷ this lead (a 0-day lead scores 1) |
| availability | min(available ÷ requested, 2) ÷ 2. Headroom is treated as reliability |
| **total** | w.price·price + w.delivery·delivery + w.availability·availability |

| Strategy | Weights |
|---|---|
| `best_value` (default) | world setting, default **0.5 / 0.3 / 0.2** |
| `lowest_price` | 1 / 0 / 0 |
| `fastest_delivery` | 0 / 1 / 0 |

Ties are broken by lower total, then shorter lead, then supplier id. The same input always gives the same ranking (tested).

### Negotiation (one round)

- **When:** negotiation is enabled, the winner is **not** the cheapest eligible quote, and this run hasn't negotiated yet.
- **Ask:** the winner is asked to improve its price, citing the cheapest competing unit price.
- **Simulated supplier answer:** `min(own, max(floor, round((own + competing) / 2)))`. It meets halfway, never goes below its hidden floor, and never raises its price.
- The reply is a message the agent has to read like any other quote. Then the run returns to `evaluating_quotations` and is re-ranked with the round-2 price.
- `savings = (old unit price − new unit price) × quantity` is stored on the run and added to the world's KPIs when the run completes.

### Approval policy (`src/domain/policy.ts`)

`approvalMode` sets the human in the loop. Rules are checked in this order:

| # | Condition | Route |
|---|---|---|
| 1 | Supplier `on_hold` or `blocked` | person (every mode) |
| 2 | `approvalMode = human` | person |
| 3 | `dailySpendCap > 0` and today's POs + this total > cap | person ("would take today's spend over the daily cap") |
| 4 | `threshold`: total ≤ `autoApproveLimit` | **auto**, else person |
| 5 | `autonomous`: `autonomousMaxPurchase = 0` or total ≤ it | **auto**, else person |

"Today" is the UTC day; spend = sum of this world's non-cancelled POs created today. Auto approvals wait `autoApproveDelaySeconds` first, so viewers see the gate. The route is re-checked when the timer fires, in case settings changed meanwhile. Each decision becomes an `approvals` row (`decided_by`: `policy:auto` / `visitor` / `owner:<email>`).

Settings saved before modes existed keep their meaning: `autoApproveLimit = 0` → `human`, otherwise `threshold`.

**Human decisions:** `approved` · `rejected` (terminal, no PO) · `changes_requested` with a new `strategy` (re-rank, then back to approval).

### Purchase orders
- `po_number = PO-<run number, 4 digits>`. `idempotency_key = run:<run id>`, which is unique, so a retry can never double-order.
- Demo mode: `is_simulated = true`, status `draft → issued → received`.
- Zoho as the showcase's source: additionally creates a purchase order in Zoho when the winning supplier is a Zoho vendor (Draft vs Issued status not yet confirmed on a real org). A failure is recorded in `external_error` and never blocks the flow ([08-integrations.md](08-integrations.md)).

### Goods receipt
Always a separate step. Creating a PO never adds stock. Sandbox: the visitor clicks **Confirm receipt** (optionally with a partial quantity). Showcase: a *simulated receiving clerk* confirms once the lead time has passed. In connected mode only the simulated balance changes; live Zoho stock changes only through Zoho's own purchase-receive ([08-integrations.md](08-integrations.md)).

## Where the AI works (Claude Opus 5.5 on Amazon Bedrock)

The AI does the language work; the engine keeps every number and decision. All of it is optional: with `AI_ENABLED=false`, or on any failure, timeout (`AI_TIMEOUT_MS`, 8 s) or refusal, the deterministic fallback runs and the workflow carries on.

| Job | Where | How it's kept honest | Fallback |
|---|---|---|---|
| **Read supplier quotes** | `agents/quoteParsing.ts` | Structured output with a zod schema (`messages.parse` + `zodOutputFormat`); `null` for anything not stated; must be complete, positive and in GHS. Supplier text is wrapped in `<supplier_reply>` and treated as data | Rules parser (`domain/quoteParser.ts`) |
| **Write the negotiation message** | `agents/writing.ts` | Given the exact prices; the text must contain both figures or it's discarded. Event `negotiation_sent.data.written_by` = `ai` / `template` | Template |
| **Explain the recommendation** ("Procurement Agent's note") | `agents/writing.ts`, `POST /runs/:id/explain` | Given only the ranking JSON and the run's stage; told the ranking is the engine's. Cached on `runs.ai.explanation`, keyed by winner + price + strategy + decision | Hidden |
| **Answer questions** ("Try it") | `agents/chat.ts` | Tool runner with **read-only** tools: `list_items`, `list_runs`, `get_run`, `list_suppliers`, `get_overview`. Max 6 tool rounds; the browser holds the history (≤ 12 turns) | 503 `ai_disabled` |

Not AI, on purpose: the reorder check, quantities, the ranking, the negotiation outcome (the simulated supplier's floor price), approval routing, POs, receipts.

Effort is `low` everywhere (Opus 5.5 always thinks; low effort keeps calls at about 2–4 s). The round-2 negotiation reply carries only a price, so the rules parser reads it.

**Bedrock endpoint:** `NABIRA_BEDROCK_API=mantle` (Bedrock's Messages API, `anthropic.claude-opus-5-5`) or `runtime` (classic InvokeModel, inference profile `us.anthropic.claude-opus-5-5`). The Amplify Bedrock integration's role allows InvokeModel but **not** `bedrock-mantle:CreateInference`, so **deployed environments use `runtime`**. Locally, either works with a Bedrock API key.

## Consumption Simulator (deterministic, not AI)

- **Round-robin:** tick *N* consumes item `(N − 1) mod count` (items ordered by SKU), `consumption_qty` units.
- It can't go below zero. When asked for more than is left, it consumes what remains and records a **lost sale** (`stockout` event, `stats.lost_sales`).
- Controls: start, pause, consume once (item, optional quantity), step (advance runs without consuming), reset (reseed, keeping settings).
- In connected mode it changes only `available_qty` (the simulated overlay). `source_qty` (what Zoho reports) is never changed by the simulator.

## World settings (`worlds.settings`, merged over defaults)

| Key | Showcase | Sandbox | Meaning |
|---|---|---|---|
| `inventorySource` | internal | internal | `internal` \| `zoho_inventory` \| `csv`. Only a *connected* source can be chosen, and only with no active runs |
| `approvalMode` | threshold | human | `human` \| `threshold` \| `autonomous` |
| `autonomousMaxPurchase` | 50000 | 50000 | autonomous: larger purchases need a person; 0 = no cap |
| `dailySpendCap` | 0 | 0 | Automatic approvals stop once today's spend would pass it; 0 = no cap |
| `strategy` | best_value | best_value | Default ranking strategy for new runs |
| `weights` | 0.5/0.3/0.2 | same | best_value weights; must sum to 1 |
| `autoApproveLimit` | 20000 | 20000 | threshold mode: GHS auto-approve limit |
| `autoApproveDelaySeconds` | 8 | 8 | Visible pause before the policy approves |
| `autoReceive` | true | false | Simulated receiving clerk |
| `simDaySeconds` | 6 | 6 | Real seconds per simulated lead-time day |
| `stepDelayMs` | 2500 | 2000 | Spacing between workflow steps |
| `negotiationEnabled` | true | true | |
| `reraiseCooldownSeconds` | 120 | 120 | After a run is rejected or fails, wait this long before the Inventory Agent raises the same item again |
| `currency` | GHS | GHS | |

Tick interval: showcase 3000 ms (`NABIRA_SHOWCASE_TICK_MS`), sandbox 2000 ms (`NABIRA_SANDBOX_TICK_MS`).

## Internal inventory (`src/server/inventory.ts`)

Nabira's own inventory is the **default source**. Items with `source = internal` can be:

| Action | Rules |
|---|---|
| Add | SKU upper-cased and unique per world; `target_level > reorder_point`; `unit_cost` required. Allowed only while the internal inventory is the active source. Emits `item_created` |
| Edit | Name, unit, category, cost: internal items only. Thresholds (reorder point, target, sold per sale): any source. Never written to a connected system |
| Adjust stock | `delta ≠ 0`, result ≥ 0, reason `count_correction` \| `damaged` \| `returned` \| `received_outside` \| `other`, optional note. Logged in `stock_adjustments`; emits `stock_adjusted`. Internal items only |
| Archive | Refused while a run for the item is active. Archived items are hidden, never consumed or replenished; history is kept |

**Generated offers** (`src/domain/offers.ts`): a new SKU gets offers from three simulated suppliers so it can be sourced. Deterministic per SKU (seeded PRNG): price = unit cost −6%…+12%, floor = 94–98% of price, lead 1–6 days, and the first supplier can always cover 1.5–2.5× the target level.

Only items from the **active source** (and not archived) are consumed, evaluated and listed.

## Seed data (`src/domain/seed.ts`)

**Items:** CEM-001 cement (100 / reorder 40 / target 120 / −15 per sale), ROD-012 iron rods, ROOF-04 roofing sheets, PVC-110 pipes, PNT-20W paint, NAIL-3 nails.

**Suppliers (all fictional):** Adum Hardware Hub (formal), Tema Builders Wholesale (brief), Suame Cement Depot (WhatsApp), Takoradi Steel & Roofing (formal), Northern Star Supplies (WhatsApp).

**Cement offers** (the original spec's A/B/C, plus one supplier that can only fill part of the order):

| Supplier | Price | Floor (hidden) | Available | Lead |
|---|---:|---:|---:|---:|
| Adum Hardware Hub | 95 | 93 | 100 | 3 d |
| Tema Builders Wholesale | 90 | 89 | 120 | 5 d |
| Suame Cement Depot | 98 | 93 | 200 | 2 d |
| Northern Star Supplies | 88 | 87 | **50** | 6 d |

# 05 · HTTP API

Base URL: the app's origin (`http://localhost:3000` locally). All bodies are JSON. All responses are JSON.

**Status:** every route marked ✅ is built and tested (13 Dec 2026). Nothing in this document is planned-only except the section "Not built".

## Conventions

- **World-scoped routes** live under `/api/w/:world`, where `:world` is `showcase` or a sandbox id (`sbx_…`).
- **Access** (`src/server/http.ts → resolveWorld`):

  | | read (GET, tick, chat, explain) | write (everything else) |
  |---|---|---|
  | `showcase` | anyone | **403 `showcase_read_only`**: the policy runs it. The owner's tools are separate routes under `/api/owner` and `/api/integrations/zoho` |
  | `sbx_…` | only the browser whose `nabira_sandbox` cookie equals the id | same |

- **Errors** always look like this:
  ```json
  { "error": { "code": "conflict", "message": "Run is completed, not awaiting approval" } }
  ```
  | HTTP | code | When |
  |---|---|---|
  | 400 | `invalid_request` | zod validation failed (message lists `path: problem`) |
  | 400 | `invalid_json` | body isn't JSON |
  | 403 | `showcase_read_only` | write to the showcase |
  | 403 | `forbidden` | sandbox belongs to another browser |
  | 404 | `not_found` / `sandbox_expired` | |
  | 409 | `conflict` | action not valid in the run's current state |
  | 401 | `owner_only` | owner route without the owner's session |
  | 429 | `rate_limited` | chat, explain, sandbox creation, CSV import over their hourly limits |
  | 503 | `ai_disabled` | chat when AI is switched off |
  | 500 | `internal` | logged server-side; message is generic |

- Unknown body fields are rejected (`.strict()`).
- Money is in the world's currency (GHS) as numbers with 2 decimals.

---

## Health

### ✅ `GET /api/health`
```json
{ "ok": true, "db_ms": 31, "version": "dev" }
```
Used by the keep-alive ping and uptime checks.

## Sandboxes

### ✅ `GET /api/sandbox`
Returns this browser's sandbox, if any.
```json
{ "world_id": "sbx_1zvwyrut0wqcdyghvqa0", "expires_at": "2026-12-14T01:37:40.000Z" }
```
`{ "world_id": null }` when there's none, or it expired.

### ✅ `POST /api/sandbox`
Creates a fresh seeded sandbox and sets the `nabira_sandbox` cookie (HttpOnly, SameSite=Lax, Secure in production, max age = `NABIRA_SANDBOX_TTL_HOURS`). **201**
```json
{ "world_id": "sbx_1zvwyrut0wqcdyghvqa0" }
```

## World

### ✅ `GET /api/w/:world`
```json
{
  "id": "showcase",
  "kind": "showcase",
  "name": "Ama Mensah Building Supplies (demo)",
  "data_mode": "demo",
  "sim_running": true,
  "tick_interval_ms": 3000,
  "tick_count": 128,
  "last_tick_at": "2026-12-13T01:40:02.110Z",
  "expires_at": null,
  "settings": {
    "strategy": "best_value",
    "weights": { "price": 0.5, "delivery": 0.3, "availability": 0.2 },
    "autoApproveLimit": 20000, "autoApproveDelaySeconds": 8, "autoReceive": true,
    "simDaySeconds": 6, "stepDelayMs": 2500, "negotiationEnabled": true, "currency": "GHS"
  },
  "stats": { "consumed": 1460, "runs_started": 9, "runs_completed": 7, "pos_created": 8, "spend": 51230, "savings": 960, "lost_sales": 0 },
  "counts": { "items": 6, "below_reorder": 1, "active_runs": 2, "pending_approvals": 1, "awaiting_receipt": 1, "purchase_orders": 8, "last_event_id": 1203 }
}
```

### ✅ `PATCH /api/w/:world` (sandbox)
Any subset; settings are merged. This is what the Settings dialog saves.
```json
{
  "settings": {
    "inventorySource": "internal",
    "approvalMode": "autonomous",
    "autonomousMaxPurchase": 25000,
    "dailySpendCap": 40000,
    "strategy": "fastest_delivery",
    "weights": { "price": 0.6, "delivery": 0.2, "availability": 0.2 }
  },
  "tick_interval_ms": 2000
}
```
| Field | Allowed |
|---|---|
| `inventorySource` | `internal` \| `zoho_inventory` \| `csv`. A non-internal source must be **connected** (`409 "Connect Zoho Inventory first…"`), and there must be **no active runs** (`409`) |
| `approvalMode` | `human` \| `threshold` \| `autonomous` |
| `autoApproveLimit`, `autonomousMaxPurchase`, `dailySpendCap` | ≥ 0 (GHS) |
| `weights` | each 0–1, sum = 1 |
| `autoApproveDelaySeconds` 0–120 · `simDaySeconds` 1–600 · `stepDelayMs` 0–30,000 · `reraiseCooldownSeconds` 0–86,400 · `tick_interval_ms` 1000–60000 | |

Returns the world summary.

### ✅ `POST /api/w/:world/tick`
The lazy clock. Pages call it every 2–3 s; the engine advances at most once per `tick_interval_ms`. Allowed on the showcase (it only moves time forward).
```json
{ "ticked": true, "tick": 129 }      // or { "ticked": false } when called too soon
```

### ✅ `POST /api/w/:world/simulator` (sandbox)
| Body | Effect |
|---|---|
| `{ "action": "start" }` / `{ "action": "pause" }` | toggle consumption |
| `{ "action": "consume_once", "item_id": "<uuid>", "qty": 15 }` | one sale of that item now (`qty` optional = item default), then evaluate and advance |
| `{ "action": "step" }` | advance due runs without consuming |
| `{ "action": "reset" }` | wipe runs, events and demo items; reseed; keep settings |

Returns the world summary.

## Events (the live feed)

### ✅ `GET /api/w/:world/events`
| Query | |
|---|---|
| `after` | cursor: return events with `id > after`, oldest first (polling) |
| `before` | page backwards |
| `run_id` | only this run's events |
| `actor` | only one actor's events (`inventory_agent`, `procurement_agent`, `simulator`, …): the agent Activity panel |
| `limit` | 1–500, default 100 |

With no `after`, it returns the **latest** `limit` events (oldest first): the first page load.

```json
{
  "events": [
    {
      "id": 321,
      "world_id": "sbx_1zvwyrut0wqcdyghvqa0",
      "run_id": "2d525c18-9613-4092-ae46-c8fa2f9e4c22",
      "at": "2026-12-13T01:37:41.402Z",
      "actor": "procurement_agent",
      "kind": "suppliers_found",
      "from_node": "agent:procurement",
      "to_node": "agent:procurement",
      "label": "Found 4 suppliers that stock Portland cement 42.5R, 50kg bag",
      "detail": "Adum Hardware Hub, Northern Star Supplies, Suame Cement Depot, Tema Builders Wholesale",
      "data": { "state": "sourcing_suppliers", "suppliers": [{ "id": "4d7b…", "code": "adum-hardware", "name": "Adum Hardware Hub" }] },
      "level": "info"
    }
  ],
  "cursor": 321
}
```
**Client loop:** `POST tick` → `GET events?after=<cursor>` → animate → repeat every 2.5 s. Deduplicate by `id`.

### Event kinds

| kind | actor | from → to | level | data |
|---|---|---|---|---|
| `world_seeded` | workflow_engine | erp → inventory | info | |
| `item_created` | human | inventory → agent:inventory | info | item_id, sku, offers |
| `stock_adjusted` | human | inventory → agent:inventory | info | item_id, before, after, delta, reason |
| `consumption` | simulator | simulator → inventory | info | item_id, sku, before, after, consumed |
| `stockout` | simulator | simulator → inventory | warning | wanted, available |
| `low_stock_detected` | inventory_agent | inventory → agent:inventory | warning | run_number, request |
| `handoff` | inventory_agent | agent:inventory → agent:procurement | info | request |
| `suppliers_found` | procurement_agent | self | info | suppliers[] |
| `no_suppliers` | procurement_agent | — | error | |
| `rfq_sent` | procurement_agent | agent:procurement → supplier:code | info | supplier_id, rfq_ref, simulated |
| `quote_received` | supplier | supplier:code → agent:procurement | info | supplier_id, simulated; `detail` = raw reply |
| `quote_parsed` | procurement_agent | self | info | parsed_by (`ai`/`rules`), fields |
| `quote_unreadable` | procurement_agent | — | warning | |
| `quotes_compared` | procurement_agent | self | info | ranking[] |
| `no_eligible_quote` | procurement_agent | — | error | |
| `negotiation_sent` | procurement_agent | agent:procurement → supplier:code | info | `detail` = message |
| `negotiation_reply` | supplier | supplier:code → agent:procurement | success / info | savings |
| `approval_requested` | procurement_agent | agent:procurement → human:approver | warning | route (`auto`/`human`), total, supplier_id |
| `approved` | policy / human | human:approver → agent:procurement | success | decided_by |
| `rejected` | human | human:approver → agent:procurement | error | |
| `changes_requested` | human | human:approver → agent:procurement | info | strategy |
| `po_created` | procurement_agent | agent:procurement → system:erp | info | po_number, simulated |
| `po_sent` | erp | system:erp → supplier:code | info | expected_at |
| `goods_received` | human | supplier:code → system:inventory | success | received_qty, by |
| `stock_updated` | inventory_agent | system:inventory → agent:inventory | info | before, after |
| `run_completed` | workflow_engine | agent:inventory → — | success | total, savings |
| `run_failed` | workflow_engine | — | error | |

Every run event carries `data.state`, so the canvas can light up the right pipeline segment.

## Inventory

### ✅ `GET /api/w/:world/items`
```json
{
  "items": [
    {
      "id": "da2bb1f7-…", "sku": "CEM-001", "name": "Portland cement 42.5R, 50kg bag", "category": "Cement", "unit": "bags",
      "source": "demo", "external_id": null,
      "source_qty": 120, "available_qty": 120, "reorder_point": 40, "target_level": 120, "consumption_qty": 15,
      "unit_cost": 92, "currency": "GHS",
      "status": "healthy",                       // healthy | low | out | replenishing
      "days_of_cover": 10.67,
      "active_run": null,                        // or { id, run_number, state }
      "last_synced_at": null, "updated_at": "2026-12-13T01:37:43.150Z"
    }
  ]
}
```

### ✅ `GET /api/w/:world/items/:itemId`
The item above plus `raw` (the external record), `consumption` (last 50 consumption events) and `runs` (last 20).

`GET /api/w/:world/items` returns only items of the world's **active inventory source**, excluding archived ones. Item detail also includes `adjustments` (last 20).

### ✅ `POST /api/w/:world/items` (sandbox, internal source)
Adds an item to the internal inventory and gives it three simulated supplier offers. **201** with the item detail.
```json
{ "sku": "TILE-30", "name": "Floor tile 30x30", "unit": "boxes", "category": "Tiles",
  "quantity": 20, "reorder_point": 8, "target_level": 40, "unit_cost": 55, "consumption_qty": 4 }
```
SKU: letters, digits, `. _ -`, up to 40 characters, stored upper-case. `consumption_qty` defaults to 10% of target. **409** on a duplicate SKU, when `target_level ≤ reorder_point`, or when the active source isn't internal.

### ✅ `PATCH /api/w/:world/items/:itemId` (sandbox)
```json
{ "reorder_point": 50, "target_level": 150, "consumption_qty": 20 }
{ "name": "Portland cement 42.5N", "unit": "bags", "category": "Cement", "unit_cost": 95 }
```
Thresholds work on any source. `name`/`unit`/`category`/`unit_cost` work on internal items only (otherwise **409** "edit it there"). `target_level` must be greater than `reorder_point`. Never written to a connected system.

### ✅ `POST /api/w/:world/items/:itemId/adjust` (sandbox, internal items)
```json
{ "delta": -15, "reason": "damaged", "note": "Water damage in store room" }
```
`reason`: `count_correction` \| `damaged` \| `returned` \| `received_outside` \| `other`. **409** if the result would go below zero, or if the item isn't internal. Returns the item detail.

### ✅ `DELETE /api/w/:world/items/:itemId` (sandbox, internal items)
Archives the item (history kept) → `{ "archived": true }`. **409** while a run for it is active.

## Runs (replenishment workflows)

### ✅ `GET /api/w/:world/runs?status=active&limit=50`
```json
{
  "runs": [
    {
      "id": "2d525c18-…", "run_number": 1, "state": "completed", "status": "completed", "strategy": "best_value",
      "started_at": "…", "completed_at": "…", "state_entered_at": "…", "last_error": null,
      "request": { "sku": "CEM-001", "recommended_purchase_quantity": 80, "…": "…" },
      "item_name": "Portland cement 42.5R, 50kg bag", "sku": "CEM-001", "unit": "bags",
      "supplier_name": "Suame Cement Depot", "total": 7520, "savings": 320, "approval_route": "human"
    }
  ]
}
```

### ✅ `GET /api/w/:world/runs/:runId`
```json
{
  "id": "2d525c18-…", "run_number": 1, "state": "completed", "status": "completed", "strategy": "best_value",
  "item": { "id": "…", "name": "Portland cement 42.5R, 50kg bag", "sku": "CEM-001", "unit": "bags" },
  "request": { "…handoff payload…": "" },
  "recommendation": {
    "strategy": "best_value", "weights": { "price": 0.5, "delivery": 0.3, "availability": 0.2 }, "requestedQty": 80,
    "winner": { "supplierId": "1197…", "unitPrice": 94, "totalPrice": 7520, "availableQty": 200, "leadDays": 2,
                "canFulfil": true, "rank": 1, "score": { "price": 0.957, "delivery": 1, "availability": 1, "total": 0.979 } },
    "cheapest": { "…": "…" }, "fastest": { "…": "…" }, "ranked": [ "…all quotes incl. excluded…" ],
    "reasons": ["Highest overall score (0.979).", "Costs 320 more than the cheapest quote.", "Fastest delivery (2 days).", "1 supplier(s) excluded: cannot fulfil the full quantity."],
    "savings": 320, "route": "human", "routeReason": "Every purchase needs a human approver."
  },
  "recommended_supplier": { "id": "1197…", "name": "Suame Cement Depot" },
  "ai": {},
  "transitions": [{ "from_state": null, "to_state": "low_stock_detected", "actor": "inventory_agent", "at": "…" }],
  "rfqs": [{ "id": "…", "supplier_name": "Adum Hardware Hub", "requested_qty": 80, "message": "Hello Adum Hardware Hub,\nRequest for quotation RFQ-0001-01…", "status": "replied", "is_simulated": true }],
  "quotes": [{
    "supplier_name": "Suame Cement Depot", "supplier_code": "suame-cement", "round": 1,
    "raw_text": "Hi boss 👋 RFQ-0001-03 received. We fit supply 200 bags @ 98 cedis each. Delivery 2 days. 50% upfront, balance on delivery. – Kofi, Suame Cement Depot",
    "unit_price": 98, "total_price": 7840, "available_qty": 200, "lead_days": 2, "parsed_by": "rules", "parse_ok": true,
    "score": { "price": 0.918, "delivery": 1, "availability": 1, "total": 0.959, "can_fulfil": true }, "rank": 1, "is_simulated": true
  }],
  "approvals": [{ "decision": "approved", "decided_by": "visitor", "reason": null, "decided_at": "…" }],
  "purchase_order": {
    "po_number": "PO-0001", "quantity": 80, "unit_price": 94, "total_amount": 7520, "currency": "GHS", "status": "received",
    "is_simulated": true, "external_system": null, "external_po_id": null, "external_error": null,
    "idempotency_key": "run:2d525c18-…", "expected_at": "…", "received_qty": 80, "received_at": "…"
  },
  "events": [ "…this run's events…" ]
}
```

### ✅ `POST /api/w/:world/runs/:runId/approval` (sandbox)
```json
{ "decision": "approved" }
{ "decision": "rejected", "reason": "Wait for next month's budget" }
{ "decision": "changes_requested", "strategy": "lowest_price", "reason": "Cash is tight" }
```
**409** if the run isn't `awaiting_approval`, so a double-click can't decide twice. Returns the run detail.

### ✅ `POST /api/w/:world/runs/:runId/receipt` (sandbox)
```json
{}                          // received the full PO quantity
{ "received_qty": 60 }      // partial delivery
```
**409** if the run isn't `awaiting_goods_receipt`. Returns the run detail.

## Suppliers and purchase orders

### ✅ `GET /api/w/:world/suppliers`
```json
{
  "suppliers": [{
    "id": "…", "code": "suame-cement", "name": "Suame Cement Depot", "location": "Suame Magazine, Kumasi",
    "contact_email": "kofi@suamecement.example", "phone": "+233 20 000 0103",
    "source": "demo", "is_simulated": true, "status": "approved", "rating": 4.6,
    "tone": "whatsapp", "terms": "50% upfront, balance on delivery",
    "offers": [{ "sku": "CEM-001", "item_name": "Portland cement 42.5R, 50kg bag", "unit": "bags", "unit_price": 98, "available_qty": 200, "lead_days": 2, "currency": "GHS" }],
    "quotes": 1, "times_ranked_first": 1, "orders": 1, "spend": 7520
  }]
}
```
`floor_price` is never returned.

### ✅ `GET /api/w/:world/purchase-orders`
```json
{ "purchase_orders": [{ "po_number": "PO-0001", "supplier_name": "Suame Cement Depot", "item_name": "…", "unit": "bags", "run_number": 1, "quantity": 80, "total_amount": 7520, "status": "received", "is_simulated": true, "…": "…" }] }
```

---

## Planned

### ✅ Agents
| Route | Returns |
|---|---|
| `GET /api/agents` | `{ agents: AgentDefinition[] }` from `src/agents/definitions.ts`: id, name, kind (`ai` = code + Claude, `deterministic` = no AI), role, description, node, actor, `runs` (how it runs), `aiUses` (`{what, when, fallback}`: exactly where Claude is used), `instructions` (the "Try it" system prompt), examples, `tools` (**workflow steps run by the engine**, `{name, description, access, gated, implementedBy, input}`; Claude does not call these), triggers, handoffs |
| `GET /api/w/:world/agents` | The same plus `stats: { events_last_hour, events_total, last_event }` for this world |
| `GET /api/w/:world/agents/:agentId` | One agent + stats + `policy` (the world's approval mode, limits, strategy, weights, negotiation) |
| Activity | `GET /api/w/:world/events?actor=procurement_agent` |

### ✅ `POST /api/w/:world/agents/:agentId/chat` ("Try it", read access, showcase too)
```json
{ "messages": [
  { "role": "user", "content": "Why did you pick that supplier for cement?" }
] }
```
→
```json
{ "reply": "For run #1 … **Suame Cement Depot** … saved **GHS 320.00** …", "tools_used": ["list_runs", "get_run"], "ms": 8315 }
```
The browser keeps the conversation: 1–12 turns, first and last from the user, each ≤ 2,000 characters. `reply` is light Markdown (bold, lists). **400** for the simulator; **503** `ai_disabled`; **429** `rate_limited` after `NABIRA_CHAT_PER_HOUR` (30) per IP hash per hour.

### ✅ `POST /api/w/:world/runs/:runId/explain` (read access)
→ `{ "text": "Suame Cement Depot came out on top …", "model": "us.anthropic.claude-opus-5-5", "cached": true }`, or `{ "text": null, "reason": "no_recommendation" | "ai_disabled" | "unavailable" }`. Generated once per (winner, price, strategy, decision) and stored on the run; 120 generations per IP hash per hour.

`POST /api/sandbox` is also rate-limited: `NABIRA_SANDBOXES_PER_HOUR` (10) per IP hash. `GET /api/health` reports `"ai": true|false`.

### Not built
| What | Note |
|---|---|
| Streaming chat replies | The "Try it" reply arrives whole (typically 4–8 s) |
| Editing the showcase's settings | The showcase is read-only; the owner can only switch its source and reset it |

### ✅ Integrations, see [08-integrations.md](08-integrations.md)

| Route | Who | Purpose |
|---|---|---|
| `GET /api/w/:world/integrations` | read | `{ active_source, integrations: [{provider: "internal", status, items}, {provider: "zoho_inventory", status, configured, org_name, last_synced_at, last_sync_result, last_error, items}, {provider: "csv", status, file, last_synced_at, last_sync_result, items}] }` |
| `POST /api/w/:world/integrations/csv` | sandbox | `multipart/form-data` (`file`, `activate`) or JSON `{ csv, filename?, activate? }` → `{ imported, updated, archived, kept_with_active_runs, offers_created, unsourceable, activated, not_activated_reason, warnings[], errors[], rows }`. **422** `invalid_csv` with `errors[]` when no row is valid; **413** over 1 MB; 30 imports/hour |
| `DELETE /api/w/:world/integrations/csv` | sandbox | Archive CSV items, back to internal → `{ disconnected: true }`; **409** while a CSV item's run is active |
| `GET /api/integrations/zoho/connect` | owner | 302 to Zoho consent with signed `state` (showcase world) |
| `GET /api/integrations/zoho/callback` | Zoho | Verifies state + owner, exchanges the code, picks the org, first sync → 302 `/owner?zoho=connected&org=…&items=…` or `/owner?zoho_error=…` |
| `POST /api/integrations/zoho/sync` | owner | → `{ items, new_items, vendors, archived, offers_created, stock_unknown[], ms }` |
| `DELETE /api/integrations/zoho` | owner | Revoke, delete secrets, archive Zoho items, showcase back to internal |

### ✅ Owner
| Route | Purpose |
|---|---|
| `GET /api/owner/me` | `{ owner: {id, email} \| null, zoho_configured }`: reads the Amplify auth session cookie; owners are `NABIRA_OWNER_EMAILS` |
| `POST /api/owner/showcase-source` | `{ source: "internal" \| "zoho_inventory" }`; Zoho must be connected, no active runs |
| `POST /api/owner/showcase-reset` | Reseed the showcase |

Owner-only routes answer **401** `owner_only` without a session. Zoho failures come back as `zoho_<code>` errors.

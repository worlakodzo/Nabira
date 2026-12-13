# 04 · Data model

Schema source: `migrations/*.sql` (applied by `aws amplifygen3 local run` locally and by `aws amplifygen3 deploy` in the cloud). Never edit an applied migration; add a new one ([10-runbook.md](10-runbook.md#schema-changes)).

## Access model

- Every table has **RLS enabled and no grants** to `anon` or `authenticated`. The Amplify Data API can't read or write anything, and the `no_api_grant` warnings at migration time are expected.
- The app's server code connects as `amplify_admin` (db-js), which RLS doesn't filter. **World isolation is enforced in application code** (`resolveWorld`) and every query filters by `world_id`.
- `private.integration_secrets` is in a non-public schema and holds only ciphertext.

## Tables

### `worlds`
| Column | Type | Notes |
|---|---|---|
| id | text PK | `showcase` or `sbx_<20 chars>` |
| kind | text | `showcase` \| `sandbox` |
| name | text | Shown in the header |
| data_mode | text | **Unused** (always `demo`); superseded by `settings.inventorySource` |
| sim_running | bool | Consumption on/off |
| tick_interval_ms | int | 500–60000 |
| tick_count | bigint | Drives round-robin consumption |
| last_tick_at | timestamptz | Tick claim guard |
| settings | jsonb | Merged over defaults ([03-domain.md](03-domain.md#world-settings-worldssettings-merged-over-defaults)), including `inventorySource` and `approvalMode` |
| stats | jsonb | Counters: `consumed`, `lost_sales`, `runs_started`, `runs_completed`, `pos_created`, `spend`, `savings` |
| expires_at | timestamptz | Sandboxes only |

### `items`
| Column | Notes |
|---|---|
| source | `internal` \| `csv` \| `zoho` (internal = Nabira's own inventory, the default) |
| external_id | Zoho `item_id` / CSV row key |
| source_qty | What the external system last reported |
| available_qty | Working balance the agents use (the simulated overlay in connected mode). `≥ 0` |
| reorder_point, target_level | Nabira's own thresholds (never written back to the ERP) |
| consumption_qty | Units per simulated sale |
| raw | The external record exactly as received ("Raw from Zoho" toggle) |
| archived_at | Set when an internal item is archived; hidden and ignored by the engine |
| unique | `(world_id, source, sku)` where `archived_at is null` |

### `stock_adjustments`
Manual stock changes on internal items: `delta` (≠ 0), `qty_before`, `qty_after` (≥ 0), `reason` (`count_correction` \| `damaged` \| `returned` \| `received_outside` \| `other`), `note`, `actor`.

### `suppliers`, `supplier_offers`
`suppliers`: `code` (stable seed key), `status` (`approved` \| `on_hold` \| `blocked`), `rating`, `is_simulated`, `source` (`demo` \| `zoho`), `external_vendor_id`, `persona` (`{tone, terms, signature}`).
`supplier_offers`: ground truth per supplier × SKU: `unit_price`, **`floor_price` (never returned by the API)**, `available_qty`, `lead_days`.

### `runs`
| Column | Notes |
|---|---|
| run_number | Per world, 1, 2, 3… |
| state / status | [03-domain.md](03-domain.md#workflow-states) |
| request | The handoff payload |
| strategy | `best_value` \| `lowest_price` \| `fastest_delivery` |
| recommended_supplier_id | Current winner |
| recommendation | `Recommendation` JSON: ranked quotes with scores, winner, cheapest, fastest, reasons, `savings`, `route`, `routeReason` |
| ai | `{ explanation: { key, text, model, at } }`: the cached "Procurement Agent's note" (Claude use 3) |
| next_action_at | When the engine next steps it (far future = waiting for a person) |
| attempts, last_error | Retry bookkeeping |
| **unique partial index** | `(item_id) where status = 'active'`: duplicate prevention |

### `run_transitions`
`from_state`, `to_state`, `actor`, `at`. A full audit of every state change.

### `rfqs`, `quotes`
`rfqs`: one per run × supplier: `requested_qty`, `message`, `status` (`sent` \| `replied` \| `declined`).
`quotes`: `round` 1 (initial) or 2 (after negotiation); `raw_text` (the supplier's words); parsed `unit_price`, `total_price`, `available_qty`, `lead_days`, `terms`; `parsed_by` (`ai` \| `rules`), `parse_ok`; `score` JSON; `rank` (null = excluded). Unique `(rfq_id, round)`.

### `approvals`
`decision` (`approved` \| `rejected` \| `changes_requested`), `decided_by`, `reason`, `decided_at`.

### `purchase_orders`
`po_number`, `quantity`, `unit_price`, `total_amount`, `status` (`draft` \| `issued` \| `received` \| `cancelled`), `is_simulated`, `external_system`, `external_po_id`, `external_error`, **`idempotency_key` unique**, `expected_at`, `received_qty`, `received_at`.

### `consumption_events`
`requested_qty`, `consumed_qty`, `qty_before`, `qty_after`, `tick`.

### `events` (the live feed)
| Column | Notes |
|---|---|
| id | bigint identity; **the polling cursor** |
| run_id | Nullable |
| actor | `simulator` \| `inventory_agent` \| `procurement_agent` \| `workflow_engine` \| `policy` \| `human` \| `supplier` \| `erp` |
| kind | [05-api.md](05-api.md#event-kinds) |
| from_node, to_node | Canvas node ids: the edge to animate |
| label, detail | Human text |
| data | Structured payload; `data.state` = the run state this event belongs to |
| level | `info` \| `success` \| `warning` \| `error` |

### `integrations`, `private.integration_secrets`
`integrations`: one per world × provider (`zoho_inventory` \| `csv`): `status`, `external_org_id`, `external_org_name`, `data_center`, `last_synced_at`, `last_sync_result`, `last_error`.
`integration_secrets`: `ciphertext` = AES-256-GCM(JSON tokens) with `NABIRA_ENCRYPTION_KEY`.

### `rate_limits`
Fixed-window counters, `bucket` → `count`, `expires_at`. Buckets: `chat:<ip hash>`, `explain:<ip hash>`, `sandbox:<ip hash>`, `csv:<ip hash>` (per-visitor limits) and `ai:<world id>` (the engine's hourly AI budget).

### `agent_chats` (unused)
Created by the first migration for chat transcripts, but **nothing reads or writes it**: "Try it" chat history lives only in the browser, which sends the last 12 turns with each message.

## Migrations

| File | What |
|---|---|
| `20261213011954_nabira_core_schema.sql` | All core tables |
| `20261213111727_internal_inventory.sql` | `items.source` `demo` → `internal`; `items.archived_at`; `stock_adjustments` |
| `20261213150129_sku_unique_per_source.sql` | SKU unique per world **per source** among non-archived items (was per world) |

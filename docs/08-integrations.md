# 08 · Integrations (Phase 4)

**Default: Nabira's internal inventory.** It works on its own, forever, with nothing to connect. Integrations are optional sources chosen in Settings → Inventory source, and only a connected one can be chosen.

**Zoho timing:** Zoho Inventory's trial lasts **14 days**, so we start it around **3–5 Jan 2027**, enough to build and verify the connector and record the video's "draft PO appears in Zoho" moment. When it expires, the integration shows *Disconnected* and the showcase keeps running on the internal inventory. **ERPNext** (open source, never expires) is the backup real connector if Zoho blocks us.

**Principle:** businesses can keep their system of record. Nabira reads items and vendors from it and writes back only **approved draft purchase orders**. Agents never call a provider's API directly; they go through a connector.

## Connector interface (`src/server/connectors/types.ts`)

```ts
export interface InventoryConnector {
  readonly provider: "demo" | "csv" | "zoho_inventory";
  readonly capabilities: {
    readItems: boolean;
    readVendors: boolean;
    createPurchaseOrder: boolean;   // draft PO in the external system
    receiveGoods: boolean;          // external purchase-receive
  };
  getItems(): Promise<ExternalItem[]>;
  getVendors?(): Promise<ExternalVendor[]>;
  createPurchaseOrder?(req: PurchaseOrderRequest): Promise<{ externalId: string; number: string; url?: string }>;
  getPurchaseOrder?(externalId: string): Promise<{ status: string; raw: unknown }>;
}

export interface ExternalItem {
  externalId: string; sku: string; name: string; unit: string;
  quantity: number;            // → items.source_qty (and the initial available_qty)
  unitCost?: number; currency?: string;
  raw: unknown;                // → items.raw ("Raw from Zoho" toggle)
}
export interface ExternalVendor { externalId: string; name: string; email?: string; phone?: string; raw: unknown }
export interface PurchaseOrderRequest {
  vendorExternalId?: string; vendorName: string;
  lines: { itemExternalId?: string; sku: string; quantity: number; unitPrice: number }[];
  reference: string;           // our PO number, e.g. PO-0007
  idempotencyKey: string;      // run:<id>
}
```

The sync service (`connectors/sync.ts`) normalizes into `items` and `suppliers`. It upserts by `(world_id, sku)` and `(world_id, code)`, sets `last_synced_at`, writes `integrations.last_sync_result`, and never touches `reorder_point` or `target_level` (those are Nabira's).

## How judges see Zoho without logging in

1. **The owner** (an email in `NABIRA_OWNER_EMAILS`, signed in with Amplify Gen 3 auth) connects a Zoho org once: *"Nabira Demo Hardware"*, seeded with the same six products.
2. The **showcase** switches to `data_mode = connected`. Items come from Zoho (badge **Live · Zoho**). The simulator works on a separate **simulated balance** (`available_qty`) and never changes Zoho stock (`source_qty`).
3. **Approved showcase purchases** create **draft POs in Zoho** (capped by `ZOHO_DAILY_PO_CAP`). Sandboxes never write to Zoho.
4. The Inventory page reads **our synced copy**, never Zoho live per request. Sync runs at most every `ZOHO_SYNC_MINUTES`, triggered by the showcase tick, or on "Sync now" (owner).

## Zoho Inventory

> ⚠️ **Verify every item below against the official docs before writing code** (https://www.zoho.com/inventory/api/v1/ and https://www.zoho.com/accounts/protocol/oauth.html). The items marked *to verify* are from memory, not checked. Record the verified value and the date here.

| Topic | Expected | Status |
|---|---|---|
| OAuth | Authorization-code flow; `https://{accounts}/oauth/v2/auth` → `/oauth/v2/token`; `access_type=offline` for a refresh token; `prompt=consent` | to verify |
| Data centres | Accounts and API hosts differ per region (`.com`, `.eu`, `.in`, `.com.au`, `.jp`, `.ca`, `.sa`). The token response includes `api_domain` | to verify |
| Access token lifetime | ~1 hour; refresh with `grant_type=refresh_token` | to verify |
| Revoke | `POST /oauth/v2/token/revoke?token=<refresh>` | to verify |
| API base | `https://{api_domain}/inventory/v1/` with `organization_id` query param and `Authorization: Zoho-oauthtoken <token>` | to verify |
| Organizations | `GET /organizations` | to verify |
| Items | `GET /items` (paged: `page`, `per_page`; `page_context.has_more_page`) | to verify |
| Vendors | `GET /contacts?contact_type=vendor` | to verify |
| Purchase orders | `POST /purchaseorders` (`vendor_id`, `line_items[{item_id, quantity, rate}]`, `reference_number`); created as draft unless issued | to verify |
| Receive | `POST /purchasereceives` against a PO. **Not used by Nabira** (receipts stay in Zoho) | to verify |
| Scopes (least privilege) | `ZohoInventory.items.READ`, `ZohoInventory.contacts.READ`, `ZohoInventory.purchaseorders.CREATE`, `ZohoInventory.purchaseorders.READ`, `ZohoInventory.settings.READ` (organizations) | to verify |
| Rate limits | Per-org daily call limits by plan, plus a per-minute limit | to verify the exact numbers for our plan |

### OAuth flow

```
Owner → GET /api/integrations/zoho/connect
      ← 302 https://{accounts}/oauth/v2/auth?client_id&scope&redirect_uri&response_type=code&access_type=offline&prompt=consent&state=<signed: world, nonce, exp>
Zoho  → GET /api/integrations/zoho/callback?code&state&accounts-server
      → verify state (HMAC with NABIRA_ENCRYPTION_KEY, 10-minute expiry, nonce single-use)
      → POST {accounts}/oauth/v2/token (code → access + refresh)
      → encrypt {refresh_token, access_token, expires_at, api_domain} → private.integration_secrets
      → GET /organizations → pick the first (or ask if several) → integrations row
      → initial sync → 302 /integrations?connected=zoho
```

### Error handling

| Case | Behaviour |
|---|---|
| Access token expired | Refresh once, retry once |
| Refresh token revoked or invalid | `integrations.status = error` with message "Reconnect Zoho"; the showcase falls back to its last synced items |
| 429 / rate limit | Back off; skip automatic sync until the next window; never fail a run because of it |
| PO creation fails | Run continues with the simulated PO; `purchase_orders.external_error` is shown in the run detail with a "Retry in Zoho" action (owner) |
| Vendor not in Zoho | Create the PO against the matching Zoho vendor by name, else record "No matching vendor in Zoho" and keep the simulated PO |

Never log tokens. Log Zoho request ids and HTTP statuses only.

### Tests
Mock `fetch` with recorded Zoho-shaped responses (`src/server/connectors/zoho/__fixtures__`): OAuth exchange, refresh, items paging, vendors, PO create, 401 → refresh → retry, 429. No test calls real Zoho.

## CSV connector

For judges' own data, inside their sandbox only.

```
sku,name,unit,quantity,reorder_point,target_level,unit_cost,consumption_qty
CEM-001,Portland cement 50kg,bags,100,40,120,92,15
```
- Required: `sku`, `name`, `quantity`. Defaults: `unit=unit`, `reorder_point=round(quantity×0.4)`, `target_level=round(quantity×1.2)`, `consumption_qty=max(1, round(quantity×0.1))`.
- ≤ 1 MB, ≤ 500 rows, UTF-8, comma or semicolon separated. Errors are reported by line number.
- Imported items get `source = csv`. Suppliers stay simulated. For SKUs no seeded supplier sells, the sandbox generates three simulated offers around `unit_cost` (±10%, deterministic from the SKU) so the agents still have something to source.

## Coming soon (shown honestly as "Planned")
ERPNext, Odoo, QuickBooks Online, Microsoft Dynamics 365 Business Central, SAP Business One, Sage, NetSuite. Each needs only a new `InventoryConnector` implementation.

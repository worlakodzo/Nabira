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

## Zoho Inventory ✅ built (tested against a fake Zoho; live test pending a Zoho org)

**Plan:** Zoho Inventory has a **forever-free plan** (50 orders/month, 1 user, 1,000 API calls/day) after its 14-day trial ([pricing](https://www.zoho.com/inventory/pricing/), checked 13 Dec 2026), so a connection can stay live through judging.

### Verified API facts (Zoho docs, 13 Dec 2026)

| Topic | Fact | Source |
|---|---|---|
| Authorize | `GET {accounts}/oauth/v2/auth?response_type=code&client_id&scope&redirect_uri&access_type=offline&prompt=consent&state` | Accounts: web-apps/authorization |
| Token | `POST {accounts}/oauth/v2/token` (`grant_type=authorization_code`, `code`, `client_id`, `client_secret`, `redirect_uri`) → `access_token`, `refresh_token` (only with `access_type=offline`), `api_domain`, `expires_in` = 3600 | Accounts: web-apps/access-token |
| Refresh | Same endpoint, `grant_type=refresh_token`; no new refresh token; ≤ 10 access tokens per 10 min per refresh token | access-token-expiry |
| Revoke | `POST {accounts}/oauth/v2/revoke/token` with `Authorization: Basic base64(id:secret)`, `token`, `token_type=refresh_token` | revoke-refresh-token |
| Multi-DC | The redirect carries `accounts-server`; use it for token calls. Hosts: accounts.zoho.com / .eu / .in / .com.au / .jp / zohocloud.ca / .sa / .uk. Enable multi-DC on the client in the API console | multi-dc |
| API | `https://www.zohoapis.<dc>/inventory/v1/…?organization_id=…`, header `Authorization: Zoho-oauthtoken <token>`; body errors `{code, message}`, `code: 0` = success | items, contacts |
| Scopes | `ZohoInventory.items.READ`, `ZohoInventory.contacts.READ`, `ZohoInventory.purchaseorders.CREATE`, `ZohoInventory.purchaseorders.READ`, `ZohoInventory.settings.READ` (comma-separated) | per-endpoint pages |
| Items | `GET /items` with `page`, `per_page` (default 200), `filter_by=Status.Active`; `page_context.has_more_page` | items, pagination |
| Vendors | `GET /contacts` has **no vendor filter**; filter `contact_type == "vendor"` ourselves | contacts |
| Purchase order | `POST /purchaseorders` with `vendor_id`, `line_items[{item_id, quantity, rate}]`, `reference_number`; response `purchaseorder.{purchaseorder_id, purchaseorder_number}` | purchaseorders |
| Limits | 100 requests/min per org; 1,000/day on Free; 429 when exceeded | introduction |

**Still to confirm on a real org** (the docs disagree): where stock lives on `/items` (`available_stock` vs `stock_on_hand` vs per-location; `stockOf()` tries each), whether `purchaseorder_number` is auto-generated (we rely on auto-numbering), and a new PO's default status (draft vs issued).

### How it works

- **Owner only.** Connect, sync and disconnect need the workspace owner, signed in with Amplify Gen 3 auth (invite-only, `NABIRA_OWNER_EMAILS`). Judges never sign in; they see the result.
- **Showcase only.** The connection belongs to the live showcase; sandboxes never touch Zoho.
- **Tokens** are AES-256-GCM encrypted (`NABIRA_ENCRYPTION_KEY`) in `private.integration_secrets`; never logged, never sent to the browser. OAuth `state` is HMAC-signed, expires in 10 minutes, and must match the signed-in owner.
- **Sync** (on connect, "Sync now", and automatically at most every `ZOHO_SYNC_MINUTES` on the showcase's ticks):
  - items → `items` with `source = zoho` (SKU from `sku`, else `item_id`); `source_qty` = Zoho stock; on first sight `available_qty` = Zoho stock and thresholds come from `reorder_level` (or 40% / 120%). Later syncs update `source_qty`, name, unit and cost, **never** `available_qty` or thresholds (those are Nabira's simulated balance and settings).
  - vendors → `suppliers` with `source = zoho` and `external_vendor_id`: **real vendor names, simulated quoting** (offers generated around each item's `purchase_rate`).
  - items gone from Zoho are archived (unless a run is restocking them).
- **Purchase orders:** when the showcase's source is Zoho and the winning supplier is a Zoho vendor, an approved purchase is also created in Zoho (`reference_number` = our PO number), capped by `ZOHO_DAILY_PO_CAP`. Failures are recorded on the PO (`external_error`) and never stop the run. Goods receipt stays in Zoho; Nabira never changes Zoho stock.
- **Disconnect** revokes the refresh token, deletes the secrets, archives Zoho items and returns the showcase to the internal inventory (refused while a Zoho run is active).

### Setting it up (owner, once)

1. Create a Zoho Inventory organization (free plan) and add a few items (with purchase rates) and 2+ vendors.
2. Zoho API console (https://api-console.zoho.com) → **Server-based Applications** → redirect URI `https://preview-fwz3--nabira.amplify.app/api/integrations/zoho/callback` (one per environment). Enable multi-DC if you're outside the US DC.
3. `aws amplifygen3 var set ZOHO_CLIENT_ID <id> -e preview`, and `printf %s "<secret>" | aws amplifygen3 var set ZOHO_CLIENT_SECRET --secret -e preview`; deploy.
4. Sign in at `/owner` → **Connect Zoho Inventory** → approve → items sync → optionally **Use Zoho** for the showcase.

### Tests
`client.test.ts` (fake Zoho, unit): consent URL, code exchange at the DC Zoho named, refusing unknown accounts servers, refresh-on-401, paging, vendor filtering, PO payload, error bodies, stock-field fallbacks. `zoho.int.test.ts` (fake Zoho, real Postgres): connect + encrypted tokens, sync, re-sync keeps the simulated balance, PO mirrored with the right vendor, disconnect.

## CSV connector ✅ built

For judges' own data, inside their sandbox only (Integrations → **Upload CSV**, or `POST /api/w/:world/integrations/csv`).

```
sku,name,unit,quantity,reorder_point,target_level,unit_cost,consumption_qty
CEM-001,Portland cement 50kg,bags,100,40,120,92,15
```
- Required: `sku`, `name`, `quantity`. Defaults: `unit=unit`, `reorder_point=round(quantity×0.4)`, `target_level=round(quantity×1.2)`, `consumption_qty=max(1, round(quantity×0.1))`.
- ≤ 1 MB, ≤ 500 rows, UTF-8, comma or semicolon separated. Errors are reported by line number.
- Header aliases are accepted (`code`→sku, `qty`/`stock`→quantity, `cost`/`price`→unit_cost, `min`/`max`, …). Invalid rows are reported by line and skipped; valid rows import.
- Imported items get `source = csv`. **Re-importing** updates matching SKUs and archives items missing from the new file (except ones a run is restocking).
- SKUs no supplier sells get three simulated offers around `unit_cost` (deterministic per SKU). Items without a `unit_cost` can't be priced and are reported as unsourceable.
- "Make it the active inventory" switches the sandbox to the CSV (only with no active runs). **Stop using CSV** archives its items and returns to the internal inventory.

## Coming soon (shown honestly as "Planned")
ERPNext, Odoo, QuickBooks Online, Microsoft Dynamics 365 Business Central, SAP Business One, Sage, NetSuite. Each needs only a new `InventoryConnector` implementation.

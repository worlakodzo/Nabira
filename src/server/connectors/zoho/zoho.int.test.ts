// Zoho connector against the local Postgres with a fake Zoho API (no network):
// connect → sync items + vendors → a run buys from a Zoho vendor → PO mirrored into "Zoho".

import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { randomBytes } from "node:crypto";
import { closePool, query } from "../../db";
import { createSandbox } from "../../worlds";
import { tick } from "../../engine/engine";
import { connectZoho, disconnectZoho, syncZoho } from "./service";

process.env.NABIRA_LOCAL_BACKEND_URL ??= "http://localhost:3001";
process.env.NABIRA_ENCRYPTION_KEY = randomBytes(32).toString("base64");
process.env.ZOHO_CLIENT_ID = "1000.TEST";
process.env.ZOHO_CLIENT_SECRET = "secret";

const createdPOs: unknown[] = [];
let world: string;

const ITEMS = [
  { item_id: "4600001", name: "Cement 50kg (Zoho)", sku: "ZC-50", unit: "bags", purchase_rate: 92, available_stock: 100, reorder_level: 40 },
  { item_id: "4600002", name: "Roofing nails (Zoho)", sku: "ZN-1", unit: "boxes", purchase_rate: 40, stock_on_hand: "30" },
];
const CONTACTS = [
  { contact_id: "900001", contact_name: "Kumasi Cement Co", contact_type: "vendor", email: "k@example.com" },
  { contact_id: "900002", contact_name: "Accra Hardware", contact_type: "vendor" },
  { contact_id: "900003", contact_name: "A Customer", contact_type: "customer" },
];

function fakeZoho() {
  return vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(String(input));
    const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
    if (url.pathname === "/oauth/v2/token") return json({ access_token: "AT", expires_in: 3600 });
    if (url.pathname.endsWith("/organizations")) return json({ code: 0, organizations: [{ organization_id: "777", name: "Nabira Demo Hardware" }] });
    if (url.pathname.endsWith("/items")) return json({ code: 0, items: ITEMS, page_context: { has_more_page: false } });
    if (url.pathname.endsWith("/contacts")) return json({ code: 0, contacts: CONTACTS, page_context: { has_more_page: false } });
    if (url.pathname.endsWith("/purchaseorders") && init?.method === "POST") {
      createdPOs.push(JSON.parse(String(init.body)));
      return json({ code: 0, purchaseorder: { purchaseorder_id: "55", purchaseorder_number: `PO-0000${createdPOs.length}` } }, 201);
    }
    return json({ code: 404, message: `no fake for ${url.pathname}` }, 404);
  });
}

beforeAll(async () => {
  await query("select 1"); // open the pool first: db-js itself uses fetch to find the local stack
  vi.stubGlobal("fetch", fakeZoho());
  world = await createSandbox();
  await query(`update public.worlds set settings = settings || $2::jsonb where id = $1`, [
    world,
    JSON.stringify({ stepDelayMs: 0, autoApproveDelaySeconds: 0, simDaySeconds: 0, approvalMode: "autonomous", autonomousMaxPurchase: 0 }),
  ]);
});

afterAll(async () => {
  vi.unstubAllGlobals();
  if (world) await query(`delete from public.worlds where id = $1`, [world]);
  await closePool();
});

describe("Zoho connector (fake Zoho, real database)", () => {
  it("connects, stores the tokens encrypted and syncs items and vendors", async () => {
    const r = await connectZoho(world, { access_token: "AT", refresh_token: "RT", expires_at: Date.now() + 3600_000, accounts_server: "https://accounts.zoho.com", api_base: "https://www.zohoapis.com" });
    expect(r.orgName).toBe("Nabira Demo Hardware");
    expect(r.sync).toMatchObject({ items: 2, new_items: 2, vendors: 2 });

    const [secret] = await query(`select s.ciphertext from private.integration_secrets s join public.integrations i on i.id = s.integration_id where i.world_id = $1`, [world]);
    expect(secret.ciphertext).toMatch(/^v1\./);
    expect(secret.ciphertext).not.toContain("RT");

    const items = await query(`select sku, source_qty, available_qty, reorder_point, unit_cost from public.items where world_id = $1 and source = 'zoho' order by sku`, [world]);
    expect(items).toEqual([
      { sku: "ZC-50", source_qty: 100, available_qty: 100, reorder_point: 40, unit_cost: 92 },
      { sku: "ZN-1", source_qty: 30, available_qty: 30, reorder_point: 12, unit_cost: 40 },
    ]);
    const vendors = await query(`select name, external_vendor_id from public.suppliers where world_id = $1 and source = 'zoho' order by name`, [world]);
    expect(vendors.map((v) => v.name)).toEqual(["Accra Hardware", "Kumasi Cement Co"]); // the customer is not a supplier
    const offers = await query(`select count(*)::int as n from public.supplier_offers o join public.suppliers s on s.id = o.supplier_id where o.world_id = $1 and s.source = 'zoho'`, [world]);
    expect(offers[0].n).toBe(4); // 2 items × 2 Zoho vendors
  });

  it("re-sync updates Zoho stock but keeps Nabira's simulated balance and thresholds", async () => {
    await query(`update public.items set available_qty = 55, reorder_point = 50 where world_id = $1 and sku = 'ZC-50' and source = 'zoho'`, [world]);
    ITEMS[0].available_stock = 90;
    await syncZoho(world);
    const [it] = await query(`select source_qty, available_qty, reorder_point from public.items where world_id = $1 and sku = 'ZC-50' and source = 'zoho' and archived_at is null`, [world]);
    expect(it).toEqual({ source_qty: 90, available_qty: 55, reorder_point: 50 });
  });

  it("an approved purchase of a Zoho item from a Zoho vendor becomes a Zoho purchase order", async () => {
    await query(`update public.worlds set settings = settings || '{"inventorySource":"zoho_inventory"}'::jsonb where id = $1`, [world]);
    await query(`update public.items set available_qty = 40 where world_id = $1 and sku = 'ZC-50' and source = 'zoho'`, [world]);
    let run: Record<string, string> | undefined;
    for (let i = 0; i < 25; i++) {
      await tick(world, { force: true, skipConsumption: true });
      [run] = await query(`select * from public.runs where world_id = $1 order by run_number desc limit 1`, [world]);
      if (run?.state === "awaiting_goods_receipt") break;
    }
    expect(run?.state).toBe("awaiting_goods_receipt");
    const [po] = await query(`select external_system, external_po_id, external_error from public.purchase_orders where run_id = $1`, [run!.id]);
    expect(po).toMatchObject({ external_system: "zoho", external_po_id: "PO-00001", external_error: null });
    expect(createdPOs[0]).toMatchObject({ vendor_id: expect.stringMatching(/^90000[12]$/), reference_number: "PO-0001", line_items: [{ item_id: "4600001", quantity: 80 }] });
  });

  it("disconnect refuses while a Zoho run is active, then archives Zoho items and returns to internal", async () => {
    await expect(disconnectZoho(world)).rejects.toThrow(/in progress/);
    await query(`update public.runs set status = 'cancelled', state = 'cancelled' where world_id = $1`, [world]);
    await disconnectZoho(world);
    const [w] = await query(`select settings->>'inventorySource' as src from public.worlds where id = $1`, [world]);
    expect(w.src).toBe("internal");
    const left = await query(`select count(*)::int as n from public.items where world_id = $1 and source = 'zoho' and archived_at is null`, [world]);
    expect(left[0].n).toBe(0);
    const secrets = await query(`select count(*)::int as n from private.integration_secrets s join public.integrations i on i.id = s.integration_id where i.world_id = $1`, [world]);
    expect(secrets[0].n).toBe(0);
  });
});

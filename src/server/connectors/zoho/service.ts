// Zoho Inventory connector service: connect, sync, draft purchase orders, disconnect.
// docs/08-integrations.md. Nabira never changes Zoho stock; it reads items and vendors
// and writes approved purchases as purchase orders.

import { query, withTx, type Db } from "../../db";
import { decrypt, encrypt } from "../../crypto";
import { emit, NODE } from "../../events";
import { generateOffers } from "@/domain/offers";
import { ZohoClient, ZohoError, revoke, stockOf, type ZohoTokens } from "./client";

const PERSONA_TONES = ["formal", "brief", "whatsapp"] as const;

async function loadIntegration(worldId: string) {
  const [row] = await query<{ id: string; status: string; ciphertext: string | null; last_synced_at: string | null }>(
    `select i.id, i.status, s.ciphertext, i.last_synced_at
       from public.integrations i left join private.integration_secrets s on s.integration_id = i.id
      where i.world_id = $1 and i.provider = 'zoho_inventory'`,
    [worldId],
  );
  return row ?? null;
}

async function saveTokens(integrationId: string, tokens: ZohoTokens, db?: Db): Promise<void> {
  const sql = `insert into private.integration_secrets (integration_id, ciphertext, updated_at) values ($1, $2, now())
               on conflict (integration_id) do update set ciphertext = excluded.ciphertext, updated_at = now()`;
  if (db) await db.query(sql, [integrationId, encrypt(JSON.stringify(tokens))]);
  else await query(sql, [integrationId, encrypt(JSON.stringify(tokens))]);
}

export async function clientFor(worldId: string): Promise<ZohoClient | null> {
  const row = await loadIntegration(worldId);
  if (!row?.ciphertext || row.status === "disconnected") return null;
  const tokens = JSON.parse(decrypt(row.ciphertext)) as ZohoTokens;
  return new ZohoClient(tokens, (t) => saveTokens(row.id, t));
}

/** After OAuth: pick the organization, store encrypted tokens, run the first sync. */
export async function connectZoho(worldId: string, tokens: ZohoTokens): Promise<{ orgName: string; sync: SyncResult }> {
  const probe = new ZohoClient(tokens, async () => {});
  const orgs = await probe.organizations();
  const wanted = process.env.ZOHO_ORGANIZATION_ID;
  const org = (wanted && orgs.find((o) => o.organization_id === wanted)) || orgs[0];
  if (!org) throw new ZohoError(400, "no_organization", "This Zoho account has no Inventory organization.");
  const withOrg: ZohoTokens = { ...probe.current, organization_id: org.organization_id };

  const integrationId = await withTx(async (db) => {
    const r = await db.query<{ id: string }>(
      `insert into public.integrations (world_id, provider, status, external_org_id, external_org_name, data_center, updated_at)
       values ($1, 'zoho_inventory', 'connected', $2, $3, $4, now())
       on conflict (world_id, provider) do update set status = 'connected', external_org_id = $2, external_org_name = $3,
         data_center = $4, last_error = null, updated_at = now()
       returning id`,
      [worldId, org.organization_id, org.name, new URL(withOrg.accounts_server).hostname],
    );
    await saveTokens(r.rows[0].id, withOrg, db);
    return r.rows[0].id;
  });
  void integrationId;
  const sync = await syncZoho(worldId);
  return { orgName: org.name, sync };
}

export interface SyncResult {
  items: number;
  new_items: number;
  vendors: number;
  archived: number;
  offers_created: number;
  stock_unknown: string[];
  ms: number;
}

/** Pull items and vendors into this world (source "zoho"). Thresholds and the simulated balance stay Nabira's. */
export async function syncZoho(worldId: string): Promise<SyncResult> {
  const started = Date.now();
  const client = await clientFor(worldId);
  if (!client) throw new ZohoError(409, "not_connected", "Zoho Inventory is not connected.");
  await query(`update public.integrations set status = 'syncing' where world_id = $1 and provider = 'zoho_inventory'`, [worldId]);
  try {
    const [items, vendors] = await Promise.all([client.items(), client.vendors()]);
    const result = await withTx(async (db) => {
      // vendors → suppliers (real names, simulated quoting behaviour)
      for (const v of vendors) {
        const tone = PERSONA_TONES[Number.parseInt(v.contact_id.slice(-4), 10) % 3 || 0] ?? "formal";
        await db.query(
          `insert into public.suppliers (world_id, code, name, contact_email, phone, source, external_vendor_id, is_simulated, persona)
           values ($1, $2, $3, $4, $5, 'zoho', $6, true, $7)
           on conflict (world_id, code) do update set name = excluded.name, contact_email = excluded.contact_email, phone = excluded.phone`,
          [worldId, `zoho-${v.contact_id}`, v.contact_name || v.company_name || "Zoho vendor", v.email ?? null, v.phone ?? v.mobile ?? null, v.contact_id, JSON.stringify({ tone, terms: "As agreed in Zoho", signature: v.contact_name })],
        );
      }

      let created = 0;
      const unknown: string[] = [];
      const seen: string[] = [];
      for (const it of items) {
        const sku = (it.sku || it.item_id).toUpperCase().replace(/[^A-Z0-9._-]/g, "-").slice(0, 40);
        seen.push(sku);
        const stock = stockOf(it);
        if (stock === null) unknown.push(sku);
        const cost = Number(it.purchase_rate ?? it.rate ?? 0) || null;
        const upd = await db.query(
          `update public.items set name = $4, unit = $5, source_qty = $6, unit_cost = $7, raw = $8, external_id = $3, last_synced_at = now(), updated_at = now()
            where world_id = $1 and source = 'zoho' and sku = $2 and archived_at is null`,
          [worldId, sku, it.item_id, it.name, it.unit || "units", stock ?? 0, cost, JSON.stringify(it)],
        );
        if (upd.rowCount) continue;
        const qty = stock ?? 0;
        const reorder = Number(it.reorder_level) > 0 ? Number(it.reorder_level) : Math.round(qty * 0.4);
        const target = Math.max(Math.round(qty * 1.2), reorder + 1);
        await db.query(
          `insert into public.items (world_id, source, external_id, name, sku, unit, source_qty, available_qty, reorder_point,
                                     target_level, consumption_qty, unit_cost, currency, raw, last_synced_at)
           values ($1,'zoho',$2,$3,$4,$5,$6,$6,$7,$8,$9,$10,'GHS',$11, now())`,
          [worldId, it.item_id, it.name, sku, it.unit || "units", qty, reorder, target, Math.max(1, Math.round(target * 0.1)), cost, JSON.stringify(it)],
        );
        created++;
      }

      // Items gone from Zoho are archived (unless a run is restocking them).
      const archived = await db.query(
        `update public.items i set archived_at = now()
          where i.world_id = $1 and i.source = 'zoho' and i.archived_at is null and not (i.sku = any($2))
            and not exists (select 1 from public.runs r where r.item_id = i.id and r.status = 'active')`,
        [worldId, seen],
      );

      // Offers: Zoho vendors quote Zoho items (simulated prices around the purchase rate).
      const pool = await db.query<{ id: string; code: string }>(
        `select id, code from public.suppliers where world_id = $1 and status <> 'blocked' and source = $2`,
        [worldId, vendors.length ? "zoho" : "demo"],
      );
      let offers = 0;
      for (const it of items) {
        const sku = (it.sku || it.item_id).toUpperCase().replace(/[^A-Z0-9._-]/g, "-").slice(0, 40);
        const has = await db.query(`select 1 from public.supplier_offers o join public.suppliers s on s.id = o.supplier_id where o.world_id = $1 and o.sku = $2 and s.source = $3 limit 1`, [worldId, sku, vendors.length ? "zoho" : "demo"]);
        const cost = Number(it.purchase_rate ?? it.rate ?? 0);
        if (has.rowCount || cost <= 0) continue;
        const [item] = (await db.query(`select target_level from public.items where world_id = $1 and source = 'zoho' and sku = $2 and archived_at is null`, [worldId, sku])).rows;
        for (const o of generateOffers(sku, cost, Number(item?.target_level ?? 10), pool.rows.map((p) => p.code))) {
          await db.query(
            `insert into public.supplier_offers (world_id, supplier_id, sku, unit_price, floor_price, available_qty, lead_days)
             values ($1,$2,$3,$4,$5,$6,$7) on conflict (supplier_id, sku) do nothing`,
            [worldId, pool.rows.find((p) => p.code === o.supplierCode)!.id, sku, o.unitPrice, o.floorPrice, o.availableQty, o.leadDays],
          );
          offers++;
        }
      }
      const r: SyncResult = { items: items.length, new_items: created, vendors: vendors.length, archived: archived.rowCount ?? 0, offers_created: offers, stock_unknown: unknown, ms: Date.now() - started };
      await db.query(
        `update public.integrations set status = 'connected', last_synced_at = now(), last_sync_result = $2, last_error = null, updated_at = now()
          where world_id = $1 and provider = 'zoho_inventory'`,
        [worldId, JSON.stringify(r)],
      );
      await emit(db, {
        worldId,
        actor: "erp",
        kind: "zoho_synced",
        from: NODE.erp,
        to: NODE.stock,
        label: `Synced ${items.length} items and ${vendors.length} vendors from Zoho Inventory`,
        detail: `${created} new · ${r.archived} archived · ${offers} simulated offers`,
        data: r as unknown as Record<string, unknown>,
      });
      return r;
    });
    return result;
  } catch (err) {
    await query(`update public.integrations set status = 'error', last_error = $2, updated_at = now() where world_id = $1 and provider = 'zoho_inventory'`, [
      worldId,
      (err as Error).message.slice(0, 500),
    ]);
    throw err;
  }
}

/** Sync at most every ZOHO_SYNC_MINUTES, piggybacking on the showcase's own ticks. */
export async function maybeAutoSync(worldId: string): Promise<void> {
  const row = await loadIntegration(worldId);
  if (!row || row.status !== "connected") return;
  const minutes = Number(process.env.ZOHO_SYNC_MINUTES ?? 10);
  if (row.last_synced_at && Date.now() - new Date(row.last_synced_at).getTime() < minutes * 60_000) return;
  await syncZoho(worldId).catch((e) => console.warn("[zoho] auto-sync failed:", (e as Error).message));
}

/**
 * Mirror an approved purchase into Zoho as a purchase order. Only when the item came from
 * Zoho and the supplier is a Zoho vendor; capped per day. Never throws: the result is recorded.
 */
export async function mirrorPurchaseOrder(
  db: Db,
  input: { worldId: string; poId: string; poNumber: string; itemId: string; supplierId: string; quantity: number; unitPrice: number },
): Promise<{ status: "created"; number: string } | { status: "skipped" | "failed"; reason: string }> {
  const [ctx] = (
    await db.query(
      `select i.source, i.external_id as item_ext, s.external_vendor_id as vendor_ext
         from public.items i, public.suppliers s where i.id = $1 and s.id = $2`,
      [input.itemId, input.supplierId],
    )
  ).rows;
  if (!ctx || ctx.source !== "zoho") return { status: "skipped", reason: "not a Zoho item" };
  if (!ctx.vendor_ext) return { status: "skipped", reason: "supplier is not a Zoho vendor" };
  const cap = Number(process.env.ZOHO_DAILY_PO_CAP ?? 10);
  const today = await db.query(
    `select count(*)::int as n from public.purchase_orders where world_id = $1 and external_system = 'zoho' and created_at >= date_trunc('day', now())`,
    [input.worldId],
  );
  if (today.rows[0].n >= cap) return { status: "skipped", reason: `daily Zoho PO cap (${cap}) reached` };
  try {
    const client = await clientFor(input.worldId);
    if (!client) return { status: "skipped", reason: "Zoho not connected" };
    const po = await client.createPurchaseOrder({
      vendorId: ctx.vendor_ext,
      reference: input.poNumber,
      lines: [{ itemId: ctx.item_ext, quantity: input.quantity, rate: input.unitPrice }],
    });
    await db.query(`update public.purchase_orders set external_system = 'zoho', external_po_id = $2, external_error = null where id = $1`, [
      input.poId,
      po.purchaseorder_number || po.purchaseorder_id,
    ]);
    return { status: "created", number: po.purchaseorder_number || po.purchaseorder_id };
  } catch (err) {
    const reason = (err as Error).message.slice(0, 300);
    await db.query(`update public.purchase_orders set external_error = $2 where id = $1`, [input.poId, reason]);
    return { status: "failed", reason };
  }
}

/** Revoke the token, forget the secrets, archive Zoho items and go back to the internal inventory. */
export async function disconnectZoho(worldId: string): Promise<void> {
  const client = await clientFor(worldId).catch(() => null);
  if (client) await revoke(client.current);
  await withTx(async (db) => {
    const active = await db.query(
      `select count(*)::int as n from public.runs r join public.items i on i.id = r.item_id where r.world_id = $1 and r.status = 'active' and i.source = 'zoho'`,
      [worldId],
    );
    if (active.rows[0].n > 0) throw new ZohoError(409, "active_runs", "A run for a Zoho item is in progress; finish or reject it first.");
    await db.query(`delete from private.integration_secrets where integration_id in (select id from public.integrations where world_id = $1 and provider = 'zoho_inventory')`, [worldId]);
    await db.query(`update public.integrations set status = 'disconnected', updated_at = now() where world_id = $1 and provider = 'zoho_inventory'`, [worldId]);
    await db.query(`update public.items set archived_at = now() where world_id = $1 and source = 'zoho' and archived_at is null`, [worldId]);
    await db.query(`update public.worlds set settings = settings || '{"inventorySource":"internal"}'::jsonb where id = $1 and settings->>'inventorySource' = 'zoho_inventory'`, [worldId]);
  });
}

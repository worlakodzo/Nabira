import { randomBytes } from "node:crypto";
import type { Db } from "./db";
import { withTx } from "./db";
import { emit, NODE } from "./events";
import {
  DEMO_BUSINESS,
  SANDBOX_SETTINGS,
  SEED_ITEMS,
  SEED_OFFERS,
  SEED_SUPPLIERS,
  SHOWCASE_SETTINGS,
  mergeSettings,
} from "@/domain/seed";
import type { InventorySource, WorldSettings } from "@/domain/types";

/** items.source value for a world's active inventory source. */
export function itemSourceOf(source: InventorySource): "internal" | "zoho" | "csv" {
  return source === "zoho_inventory" ? "zoho" : source;
}

export const SHOWCASE_ID = "showcase";

export interface WorldRow {
  id: string;
  kind: "showcase" | "sandbox";
  name: string;
  data_mode: "demo" | "connected";
  sim_running: boolean;
  tick_interval_ms: number;
  tick_count: number;
  last_tick_at: string | null;
  settings: WorldSettings;
  stats: Record<string, number>;
  created_at: string;
  expires_at: string | null;
}

export function isSandboxId(id: string): boolean {
  return /^sbx_[a-z0-9]{20}$/.test(id);
}

export function settingsFor(row: { kind?: string; settings?: unknown }): WorldSettings {
  return mergeSettings(row.settings, row.kind === "showcase" ? SHOWCASE_SETTINGS : SANDBOX_SETTINGS);
}

export async function getWorld(db: Db, id: string): Promise<WorldRow | null> {
  const r = await db.query(`select * from public.worlds where id = $1`, [id]);
  if (!r.rows[0]) return null;
  return { ...r.rows[0], settings: settingsFor(r.rows[0]) } as WorldRow;
}

/** Creates the showcase world on first use. Safe to call on every request. */
export async function ensureShowcase(): Promise<void> {
  await withTx(async (db) => {
    const created = await db.query(
      `insert into public.worlds (id, kind, name, settings, tick_interval_ms)
       values ($1, 'showcase', $2, $3, $4)
       on conflict (id) do nothing returning id`,
      [SHOWCASE_ID, DEMO_BUSINESS, JSON.stringify(SHOWCASE_SETTINGS), Number(process.env.NABIRA_SHOWCASE_TICK_MS ?? 3000)],
    );
    if (created.rowCount) await seedWorld(db, SHOWCASE_ID);
  });
}

export async function createSandbox(): Promise<string> {
  const id = `sbx_${randomBytes(15).toString("base64url").toLowerCase().replace(/[^a-z0-9]/g, "").padEnd(20, "0").slice(0, 20)}`;
  const ttlHours = Number(process.env.NABIRA_SANDBOX_TTL_HOURS ?? 24);
  await withTx(async (db) => {
    await db.query(
      `insert into public.worlds (id, kind, name, settings, tick_interval_ms, sim_running, expires_at)
       values ($1, 'sandbox', $2, $3, $4, false, now() + make_interval(hours => $5))`,
      [id, `${DEMO_BUSINESS} — your sandbox`, JSON.stringify(SANDBOX_SETTINGS), Number(process.env.NABIRA_SANDBOX_TICK_MS ?? 2000), ttlHours],
    );
    await seedWorld(db, id);
  });
  return id;
}

/** Wipes a world's operational data and reseeds it. Settings are kept. */
export async function resetWorld(id: string): Promise<void> {
  await withTx(async (db) => {
    const w = await db.query(`select id from public.worlds where id = $1 for update`, [id]);
    if (!w.rowCount) throw new Error("world not found");
    // runs cascade to rfqs, quotes, approvals, purchase_orders, transitions
    await db.query(`delete from public.events where world_id = $1`, [id]);
    await db.query(`delete from public.runs where world_id = $1`, [id]);
    await db.query(`delete from public.consumption_events where world_id = $1`, [id]);
    await db.query(`delete from public.supplier_offers where world_id = $1`, [id]);
    await db.query(`delete from public.suppliers where world_id = $1`, [id]);
    await db.query(`delete from public.items where world_id = $1 and source = 'internal'`, [id]);
    await db.query(`update public.worlds set tick_count = 0, last_tick_at = null, stats = '{}'::jsonb where id = $1`, [id]);
    await seedWorld(db, id);
  });
}

async function seedWorld(db: Db, worldId: string): Promise<void> {
  for (const it of SEED_ITEMS) {
    await db.query(
      `insert into public.items (world_id, source, name, sku, category, unit, source_qty, available_qty,
                                 reorder_point, target_level, consumption_qty, unit_cost, currency)
       values ($1,'internal',$2,$3,$4,$5,$6,$6,$7,$8,$9,$10,'GHS')
       on conflict (world_id, source, sku) where archived_at is null do nothing`,
      [worldId, it.name, it.sku, it.category, it.unit, it.qty, it.reorderPoint, it.targetLevel, it.consumptionQty, it.unitCost],
    );
  }
  const supplierIds = new Map<string, string>();
  for (const s of SEED_SUPPLIERS) {
    const r = await db.query<{ id: string }>(
      `insert into public.suppliers (world_id, code, name, location, contact_email, phone, rating, persona)
       values ($1,$2,$3,$4,$5,$6,$7,$8) returning id`,
      [worldId, s.code, s.name, s.location, s.email, s.phone, s.rating, JSON.stringify(s.persona)],
    );
    supplierIds.set(s.code, r.rows[0].id);
  }
  for (const o of SEED_OFFERS) {
    await db.query(
      `insert into public.supplier_offers (world_id, supplier_id, sku, unit_price, floor_price, available_qty, lead_days)
       values ($1,$2,$3,$4,$5,$6,$7)`,
      [worldId, supplierIds.get(o.supplier), o.sku, o.unitPrice, o.floorPrice, o.availableQty, o.leadDays],
    );
  }
  await emit(db, {
    worldId,
    actor: "workflow_engine",
    kind: "world_seeded",
    from: NODE.erp,
    to: NODE.stock,
    label: `Loaded ${SEED_ITEMS.length} demo items and ${SEED_SUPPLIERS.length} simulated suppliers`,
  });
}

/** Deletes expired sandboxes. Called opportunistically from the showcase tick. */
export async function purgeExpiredSandboxes(db: Db): Promise<number> {
  const r = await db.query(
    `delete from public.worlds where kind = 'sandbox' and expires_at < now()
     and id in (select id from public.worlds where kind = 'sandbox' and expires_at < now() limit 20)`,
  );
  return r.rowCount ?? 0;
}

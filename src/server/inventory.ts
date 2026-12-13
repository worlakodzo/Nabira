// Internal inventory: Nabira's own item records (the default inventory source).
// Connected sources (Zoho, CSV) are read-only here; only their thresholds are ours.

import { withTx } from "./db";
import { emit, NODE } from "./events";
import { ConflictError, NotFoundError } from "./engine/engine";
import { generateOffers } from "@/domain/offers";
import { round2 } from "@/domain/replenishment";

export const ADJUSTMENT_REASONS = ["count_correction", "damaged", "returned", "received_outside", "other"] as const;
export type AdjustmentReason = (typeof ADJUSTMENT_REASONS)[number];

export interface NewItem {
  sku: string;
  name: string;
  unit: string;
  category?: string;
  quantity: number;
  reorder_point: number;
  target_level: number;
  unit_cost: number;
  consumption_qty?: number;
}

export async function createItem(worldId: string, input: NewItem, actor: string): Promise<string> {
  if (input.target_level <= input.reorder_point) throw new ConflictError("Target level must be above the reorder point");
  return withTx(async (db) => {
    const sku = input.sku.trim().toUpperCase();
    const exists = await db.query(`select 1 from public.items where world_id = $1 and source = 'internal' and sku = $2 and archived_at is null`, [worldId, sku]);
    if (exists.rowCount) throw new ConflictError(`An item with SKU ${sku} already exists`);
    const consumption = input.consumption_qty ?? Math.max(1, Math.round(input.target_level * 0.1));
    const r = await db.query<{ id: string }>(
      `insert into public.items (world_id, source, name, sku, category, unit, source_qty, available_qty,
                                 reorder_point, target_level, consumption_qty, unit_cost, currency)
       values ($1,'internal',$2,$3,$4,$5,$6,$6,$7,$8,$9,$10,'GHS') returning id`,
      [worldId, input.name.trim(), sku, input.category?.trim() || null, input.unit.trim(), input.quantity, input.reorder_point, input.target_level, consumption, input.unit_cost],
    );
    const itemId = r.rows[0].id;

    // Give the Procurement Agent a market for it: simulated offers from existing suppliers
    // that don't sell this SKU yet (deterministic per SKU).
    const suppliers = await db.query<{ id: string; code: string }>(
      `select s.id, s.code from public.suppliers s
        where s.world_id = $1 and s.is_simulated and s.status <> 'blocked'
          and not exists (select 1 from public.supplier_offers o where o.supplier_id = s.id and o.sku = $2)`,
      [worldId, sku],
    );
    const offers = generateOffers(sku, input.unit_cost, input.target_level, suppliers.rows.map((s) => s.code));
    for (const o of offers) {
      const sid = suppliers.rows.find((s) => s.code === o.supplierCode)!.id;
      await db.query(
        `insert into public.supplier_offers (world_id, supplier_id, sku, unit_price, floor_price, available_qty, lead_days)
         values ($1,$2,$3,$4,$5,$6,$7)`,
        [worldId, sid, sku, o.unitPrice, o.floorPrice, o.availableQty, o.leadDays],
      );
    }
    await emit(db, {
      worldId,
      actor: "human",
      kind: "item_created",
      from: NODE.stock,
      to: NODE.inventoryAgent,
      label: `${actor} added ${input.name.trim()} (${sku}) with ${input.quantity} ${input.unit}`,
      detail: `${offers.length} simulated suppliers can quote it`,
      data: { item_id: itemId, sku, offers: offers.length },
    });
    return itemId;
  });
}

export interface ItemPatch {
  name?: string;
  unit?: string;
  category?: string | null;
  unit_cost?: number;
  reorder_point?: number;
  target_level?: number;
  consumption_qty?: number;
}

/** Thresholds can change on any source; descriptive fields only on internal items. */
export async function updateItem(worldId: string, itemId: string, patch: ItemPatch): Promise<void> {
  await withTx(async (db) => {
    const [item] = (await db.query(`select * from public.items where id = $1 and world_id = $2 and archived_at is null for update`, [itemId, worldId])).rows;
    if (!item) throw new NotFoundError("Item not found");
    const descriptive = patch.name !== undefined || patch.unit !== undefined || patch.category !== undefined || patch.unit_cost !== undefined;
    if (descriptive && item.source !== "internal")
      throw new ConflictError(`This item comes from ${item.source === "zoho" ? "Zoho Inventory" : "a CSV import"}; edit it there. Only thresholds can be changed here.`);
    const reorder = patch.reorder_point ?? Number(item.reorder_point);
    const target = patch.target_level ?? Number(item.target_level);
    if (target <= reorder) throw new ConflictError("Target level must be above the reorder point");
    await db.query(
      `update public.items set
         name = coalesce($3, name), unit = coalesce($4, unit),
         category = case when $5::boolean then $6 else category end,
         unit_cost = coalesce($7, unit_cost),
         reorder_point = $8, target_level = $9, consumption_qty = coalesce($10, consumption_qty),
         updated_at = now()
       where id = $1 and world_id = $2`,
      [itemId, worldId, patch.name?.trim() ?? null, patch.unit?.trim() ?? null, patch.category !== undefined, patch.category?.trim() || null, patch.unit_cost ?? null, reorder, target, patch.consumption_qty ?? null],
    );
  });
}

export async function adjustStock(
  worldId: string,
  itemId: string,
  input: { delta: number; reason: AdjustmentReason; note?: string },
  actor: string,
): Promise<void> {
  await withTx(async (db) => {
    const [item] = (await db.query(`select * from public.items where id = $1 and world_id = $2 and archived_at is null for update`, [itemId, worldId])).rows;
    if (!item) throw new NotFoundError("Item not found");
    if (item.source !== "internal") throw new ConflictError("Stock for connected items changes in the connected system, not here");
    const before = Number(item.available_qty);
    const after = round2(before + input.delta);
    if (after < 0) throw new ConflictError(`Only ${before} ${item.unit} in stock; can't remove ${-input.delta}`);
    await db.query(`update public.items set available_qty = $2, source_qty = $2, updated_at = now() where id = $1`, [itemId, after]);
    await db.query(
      `insert into public.stock_adjustments (world_id, item_id, delta, qty_before, qty_after, reason, note, actor)
       values ($1,$2,$3,$4,$5,$6,$7,$8)`,
      [worldId, itemId, input.delta, before, after, input.reason, input.note ?? null, actor],
    );
    await emit(db, {
      worldId,
      actor: "human",
      kind: "stock_adjusted",
      from: NODE.stock,
      to: NODE.inventoryAgent,
      label: `${actor} adjusted ${item.name}: ${before} → ${after} ${item.unit}`,
      detail: `${input.reason.replace("_", " ")}${input.note ? ` — ${input.note}` : ""}`,
      data: { item_id: itemId, before, after, delta: input.delta, reason: input.reason },
    });
  });
}

/** Archive keeps history; refused while a replenishment run for the item is active. */
export async function archiveItem(worldId: string, itemId: string): Promise<void> {
  await withTx(async (db) => {
    const [item] = (await db.query(`select * from public.items where id = $1 and world_id = $2 and archived_at is null for update`, [itemId, worldId])).rows;
    if (!item) throw new NotFoundError("Item not found");
    if (item.source !== "internal") throw new ConflictError("Connected items are removed in the connected system");
    const active = await db.query(`select run_number from public.runs where item_id = $1 and status = 'active'`, [itemId]);
    if (active.rowCount) throw new ConflictError(`Run #${active.rows[0].run_number} is restocking this item; finish or reject it first`);
    await db.query(`update public.items set archived_at = now() where id = $1`, [itemId]);
  });
}

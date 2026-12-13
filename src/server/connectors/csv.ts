// CSV connector: a person's own item list becomes the world's "csv" inventory source.
// Re-importing updates matching SKUs and archives items missing from the new file.

import type { Db } from "../db";
import { withTx } from "../db";
import { emit, NODE } from "../events";
import { ConflictError } from "../engine/engine";
import { generateOffers } from "@/domain/offers";
import type { CsvIssue, CsvItem } from "@/domain/csv";
import type { WorldSettings } from "@/domain/types";

export interface CsvImportResult {
  imported: number;
  updated: number;
  archived: number;
  kept_with_active_runs: string[];
  offers_created: number;
  unsourceable: string[];
  activated: boolean;
  not_activated_reason: string | null;
  warnings: CsvIssue[];
}

export async function importCsv(
  worldId: string,
  items: CsvItem[],
  opts: { filename: string; activate: boolean; warnings: CsvIssue[] },
): Promise<CsvImportResult> {
  return withTx(async (db) => {
    await db.query(`select id from public.worlds where id = $1 for update`, [worldId]); // serialize with ticks
    let imported = 0;
    let updated = 0;
    for (const it of items) {
      const raw = JSON.stringify({ ...it.raw, _line: it.line, _file: opts.filename });
      const r = await db.query(
        `update public.items set name = $4, unit = $5, category = $6, source_qty = $7, available_qty = $7,
                reorder_point = $8, target_level = $9, consumption_qty = $10, unit_cost = $11, raw = $12,
                external_id = $3, last_synced_at = now(), updated_at = now()
          where world_id = $1 and source = 'csv' and sku = $2 and archived_at is null`,
        [worldId, it.sku, it.sku, it.name, it.unit, it.category, it.quantity, it.reorderPoint, it.targetLevel, it.consumptionQty, it.unitCost, raw],
      );
      if (r.rowCount) {
        updated++;
        continue;
      }
      await db.query(
        `insert into public.items (world_id, source, external_id, name, sku, category, unit, source_qty, available_qty,
                                   reorder_point, target_level, consumption_qty, unit_cost, currency, raw, last_synced_at)
         values ($1,'csv',$2,$3,$2,$4,$5,$6,$6,$7,$8,$9,$10,'GHS',$11, now())`,
        [worldId, it.sku, it.name, it.category, it.unit, it.quantity, it.reorderPoint, it.targetLevel, it.consumptionQty, it.unitCost, raw],
      );
      imported++;
    }

    // Archive CSV items that are no longer in the file, unless a run is restocking them.
    const gone = await db.query<{ id: string; sku: string; active: boolean }>(
      `select i.id, i.sku, exists (select 1 from public.runs r where r.item_id = i.id and r.status = 'active') as active
         from public.items i
        where i.world_id = $1 and i.source = 'csv' and i.archived_at is null and not (i.sku = any($2))`,
      [worldId, items.map((i) => i.sku)],
    );
    const keep = gone.rows.filter((g) => g.active).map((g) => g.sku);
    const archiveIds = gone.rows.filter((g) => !g.active).map((g) => g.id);
    if (archiveIds.length) await db.query(`update public.items set archived_at = now() where id = any($1)`, [archiveIds]);

    const { created, unsourceable } = await ensureOffers(db, worldId, items);

    await db.query(
      `insert into public.integrations (world_id, provider, status, external_org_name, last_synced_at, last_sync_result, updated_at)
       values ($1, 'csv', 'connected', $2, now(), $3, now())
       on conflict (world_id, provider) do update set status = 'connected', external_org_name = $2, last_synced_at = now(),
         last_sync_result = $3, last_error = null, updated_at = now()`,
      [worldId, opts.filename, JSON.stringify({ imported, updated, archived: archiveIds.length, offers_created: created, rows: items.length })],
    );

    let activated = false;
    let notActivatedReason: string | null = null;
    if (opts.activate) {
      const active = await db.query(`select count(*)::int as n from public.runs where world_id = $1 and status = 'active'`, [worldId]);
      if (active.rows[0].n > 0) notActivatedReason = "Replenishment runs are still in progress; switch the source in Settings once they finish.";
      else {
        await db.query(`update public.worlds set settings = settings || '{"inventorySource":"csv"}'::jsonb where id = $1`, [worldId]);
        activated = true;
      }
    }

    await emit(db, {
      worldId,
      actor: "erp",
      kind: "csv_imported",
      from: NODE.erp,
      to: NODE.stock,
      label: `Imported ${items.length} items from ${opts.filename}`,
      detail: `${imported} new, ${updated} updated, ${archiveIds.length} archived; ${created} simulated supplier offers created${activated ? ". CSV is now the active inventory." : ""}`,
      data: { imported, updated, archived: archiveIds.length, offers_created: created, activated },
    });

    return {
      imported,
      updated,
      archived: archiveIds.length,
      kept_with_active_runs: keep,
      offers_created: created,
      unsourceable,
      activated,
      not_activated_reason: notActivatedReason,
      warnings: opts.warnings,
    };
  });
}

/**
 * SKUs no supplier sells get simulated offers (as for new internal items), so the
 * Procurement Agent can source them. Items without a unit cost can't be priced.
 */
async function ensureOffers(db: Db, worldId: string, items: CsvItem[]): Promise<{ created: number; unsourceable: string[] }> {
  const suppliers = await db.query<{ id: string; code: string }>(
    `select id, code from public.suppliers where world_id = $1 and is_simulated and status <> 'blocked'`,
    [worldId],
  );
  const existing = await db.query<{ sku: string }>(`select distinct sku from public.supplier_offers where world_id = $1`, [worldId]);
  const covered = new Set(existing.rows.map((r) => r.sku));
  let created = 0;
  const unsourceable: string[] = [];
  for (const it of items) {
    if (covered.has(it.sku)) continue;
    if (it.unitCost === null) {
      unsourceable.push(it.sku);
      continue;
    }
    for (const o of generateOffers(it.sku, it.unitCost, it.targetLevel, suppliers.rows.map((s) => s.code))) {
      const sid = suppliers.rows.find((s) => s.code === o.supplierCode)!.id;
      await db.query(
        `insert into public.supplier_offers (world_id, supplier_id, sku, unit_price, floor_price, available_qty, lead_days)
         values ($1,$2,$3,$4,$5,$6,$7) on conflict (supplier_id, sku) do nothing`,
        [worldId, sid, it.sku, o.unitPrice, o.floorPrice, o.availableQty, o.leadDays],
      );
      created++;
    }
  }
  return { created, unsourceable };
}

/** Stop using the CSV: back to the internal inventory, CSV items archived (history kept). */
export async function disconnectCsv(worldId: string, settings: WorldSettings): Promise<void> {
  await withTx(async (db) => {
    const active = await db.query(
      `select count(*)::int as n from public.runs r join public.items i on i.id = r.item_id
        where r.world_id = $1 and r.status = 'active' and i.source = 'csv'`,
      [worldId],
    );
    if (active.rows[0].n > 0) throw new ConflictError("A replenishment run for a CSV item is in progress; finish or reject it first.");
    await db.query(`update public.items set archived_at = now() where world_id = $1 and source = 'csv' and archived_at is null`, [worldId]);
    await db.query(`update public.integrations set status = 'disconnected', updated_at = now() where world_id = $1 and provider = 'csv'`, [worldId]);
    if (settings.inventorySource === "csv") {
      await db.query(`update public.worlds set settings = settings || '{"inventorySource":"internal"}'::jsonb where id = $1`, [worldId]);
    }
  });
}

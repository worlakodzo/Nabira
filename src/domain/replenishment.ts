import type { Item, ReplenishmentRequest } from "./types";

/** Only true when available <= reorder point. Never decided by the model. */
export function needsReplenishment(item: Pick<Item, "availableQty" | "reorderPoint">): boolean {
  return item.availableQty <= item.reorderPoint;
}

/** target - available, never negative. */
export function replenishmentQuantity(item: Pick<Item, "availableQty" | "targetLevel">): number {
  return Math.max(0, round2(item.targetLevel - item.availableQty));
}

export function buildReplenishmentRequest(item: Item, now: Date): ReplenishmentRequest | null {
  if (!needsReplenishment(item)) return null;
  const qty = replenishmentQuantity(item);
  if (qty <= 0) return null;
  return {
    item_id: item.id,
    item_name: item.name,
    sku: item.sku,
    unit: item.unit,
    current_quantity: item.availableQty,
    reorder_point: item.reorderPoint,
    target_quantity: item.targetLevel,
    recommended_purchase_quantity: qty,
    source: "inventory_agent",
    status: "pending_procurement",
    detected_at: now.toISOString(),
  };
}

export type StockStatus = "healthy" | "low" | "out" | "replenishing";

export function stockStatus(
  item: Pick<Item, "availableQty" | "reorderPoint">,
  hasActiveRun: boolean,
): StockStatus {
  if (item.availableQty <= 0) return "out";
  if (hasActiveRun) return "replenishing";
  if (needsReplenishment(item)) return "low";
  return "healthy";
}

/**
 * Days of cover = available / average daily consumption. `ticksPerDay` converts
 * per-tick consumption into the simulated day. Returns null when nothing is consumed.
 */
export function daysOfCover(available: number, consumedPerDay: number): number | null {
  if (consumedPerDay <= 0) return null;
  return round2(available / consumedPerDay);
}

export function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

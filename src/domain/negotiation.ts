import { round2 } from "./replenishment";
import type { Recommendation } from "./types";

/**
 * Negotiate only when the recommended supplier is not already the cheapest:
 * ask it to move toward the cheapest unit price. One round, never more.
 */
export function shouldNegotiate(rec: Recommendation): boolean {
  if (!rec.winner || !rec.cheapest) return false;
  return rec.winner.supplierId !== rec.cheapest.supplierId && rec.winner.unitPrice > rec.cheapest.unitPrice;
}

/**
 * The simulated supplier's counter-offer. It meets the buyer halfway between its
 * own price and the competing price, but never goes below its hidden floor.
 * Rounded to whole cedis like a real counter-offer.
 */
export function supplierCounterOffer(ownPrice: number, competingPrice: number, floorPrice: number): number {
  const halfway = Math.round((ownPrice + competingPrice) / 2);
  return round2(Math.min(ownPrice, Math.max(floorPrice, halfway)));
}

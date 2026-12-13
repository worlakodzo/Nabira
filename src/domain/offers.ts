// Simulated supplier offers for items a person adds to the internal inventory.
// Deterministic from the SKU, so the same item always gets the same market.

export interface GeneratedOffer {
  supplierCode: string;
  unitPrice: number;
  floorPrice: number;
  availableQty: number;
  leadDays: number;
}

export function generateOffers(
  sku: string,
  unitCost: number,
  targetLevel: number,
  supplierCodes: string[],
  count = 3,
): GeneratedOffer[] {
  if (supplierCodes.length === 0 || unitCost <= 0) return [];
  const rand = mulberry32(hash(sku));
  const pool = [...supplierCodes].sort();
  // deterministic shuffle, then take `count`
  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }
  const need = Math.max(1, targetLevel);
  return pool.slice(0, Math.min(count, pool.length)).map((code, i) => {
    const unitPrice = round2(unitCost * (0.94 + rand() * 0.18)); // −6% … +12% of cost
    const floorPrice = round2(unitPrice * (0.94 + rand() * 0.04));
    // the first supplier can always cover a full restock; the others vary
    const availableQty = Math.round(need * (i === 0 ? 1.5 + rand() : 0.6 + rand() * 2));
    const leadDays = 1 + Math.floor(rand() * 6);
    return { supplierCode: code, unitPrice, floorPrice, availableQty, leadDays };
  });
}

function hash(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}

function mulberry32(seed: number): () => number {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

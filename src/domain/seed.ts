// Demo world seed: "Ama Mensah Building Supplies", a fictional building-materials
// shop in Kumasi, Ghana. Every supplier, price and quantity here is fictional.

import type { SupplierPersona } from "./suppliers";
import type { WorldSettings } from "./types";
import { DEFAULT_WEIGHTS } from "./scoring";

export const DEMO_BUSINESS = "Ama Mensah Building Supplies (demo)";

export interface SeedItem {
  sku: string;
  name: string;
  category: string;
  unit: string;
  qty: number;
  reorderPoint: number;
  targetLevel: number;
  consumptionQty: number;
  unitCost: number;
}

export const SEED_ITEMS: SeedItem[] = [
  // The cement numbers are the reference scenario from docs/06-scenarios.md: 100 → 40, buy 80.
  { sku: "CEM-001", name: "Portland cement 42.5R, 50kg bag", category: "Cement", unit: "bags", qty: 100, reorderPoint: 40, targetLevel: 120, consumptionQty: 15, unitCost: 92 },
  { sku: "ROD-012", name: "Iron rod 12mm × 12m", category: "Steel", unit: "lengths", qty: 160, reorderPoint: 60, targetLevel: 200, consumptionQty: 18, unitCost: 105 },
  { sku: "ROOF-04", name: "Aluminium roofing sheet 0.4mm", category: "Roofing", unit: "sheets", qty: 90, reorderPoint: 30, targetLevel: 100, consumptionQty: 10, unitCost: 78 },
  { sku: "PVC-110", name: "PVC pipe 110mm × 5.8m", category: "Plumbing", unit: "pipes", qty: 70, reorderPoint: 25, targetLevel: 80, consumptionQty: 8, unitCost: 62 },
  { sku: "PNT-20W", name: "Emulsion paint 20L, white", category: "Paint", unit: "buckets", qty: 40, reorderPoint: 15, targetLevel: 50, consumptionQty: 5, unitCost: 280 },
  { sku: "NAIL-3", name: "Wire nails 3\", 25kg box", category: "Fasteners", unit: "boxes", qty: 30, reorderPoint: 10, targetLevel: 35, consumptionQty: 4, unitCost: 410 },
];

export interface SeedSupplier {
  code: string;
  name: string;
  location: string;
  email: string;
  phone: string;
  rating: number;
  persona: SupplierPersona;
}

export const SEED_SUPPLIERS: SeedSupplier[] = [
  { code: "adum-hardware", name: "Adum Hardware Hub", location: "Adum, Kumasi", email: "sales@adumhardware.example", phone: "+233 20 000 0101", rating: 4.3, persona: { tone: "formal", terms: "Cash on delivery", signature: "Adum Hardware Hub" } },
  { code: "tema-wholesale", name: "Tema Builders Wholesale", location: "Community 1, Tema", email: "orders@temabuilders.example", phone: "+233 20 000 0102", rating: 4.1, persona: { tone: "brief", terms: "30 days credit", signature: "TBW Sales" } },
  { code: "suame-cement", name: "Suame Cement Depot", location: "Suame Magazine, Kumasi", email: "kofi@suamecement.example", phone: "+233 20 000 0103", rating: 4.6, persona: { tone: "whatsapp", terms: "50% upfront, balance on delivery", signature: "– Kofi, Suame Cement Depot" } },
  { code: "takoradi-steel", name: "Takoradi Steel & Roofing", location: "Market Circle, Takoradi", email: "info@taksteel.example", phone: "+233 20 000 0104", rating: 4.0, persona: { tone: "formal", terms: "Payment within 14 days", signature: "Takoradi Steel & Roofing Ltd" } },
  { code: "northern-star", name: "Northern Star Supplies", location: "Central Market, Tamale", email: "hello@northernstar.example", phone: "+233 20 000 0105", rating: 3.8, persona: { tone: "whatsapp", terms: "Full payment before dispatch", signature: "– Northern Star" } },
];

export interface SeedOffer {
  supplier: string;
  sku: string;
  unitPrice: number;
  floorPrice: number;
  availableQty: number;
  leadDays: number;
}

export const SEED_OFFERS: SeedOffer[] = [
  // Cement: the three quotes from the original spec (A/B/C), plus one partial supplier.
  { supplier: "adum-hardware", sku: "CEM-001", unitPrice: 95, floorPrice: 93, availableQty: 100, leadDays: 3 },
  { supplier: "tema-wholesale", sku: "CEM-001", unitPrice: 90, floorPrice: 89, availableQty: 120, leadDays: 5 },
  { supplier: "suame-cement", sku: "CEM-001", unitPrice: 98, floorPrice: 93, availableQty: 200, leadDays: 2 },
  { supplier: "northern-star", sku: "CEM-001", unitPrice: 88, floorPrice: 87, availableQty: 50, leadDays: 6 },

  { supplier: "takoradi-steel", sku: "ROD-012", unitPrice: 102, floorPrice: 98, availableQty: 400, leadDays: 4 },
  { supplier: "tema-wholesale", sku: "ROD-012", unitPrice: 99, floorPrice: 97, availableQty: 180, leadDays: 6 },
  { supplier: "adum-hardware", sku: "ROD-012", unitPrice: 108, floorPrice: 101, availableQty: 160, leadDays: 2 },

  { supplier: "takoradi-steel", sku: "ROOF-04", unitPrice: 76, floorPrice: 72, availableQty: 300, leadDays: 3 },
  { supplier: "adum-hardware", sku: "ROOF-04", unitPrice: 81, floorPrice: 77, availableQty: 90, leadDays: 1 },
  { supplier: "northern-star", sku: "ROOF-04", unitPrice: 74, floorPrice: 73, availableQty: 60, leadDays: 7 },

  { supplier: "tema-wholesale", sku: "PVC-110", unitPrice: 58, floorPrice: 56, availableQty: 250, leadDays: 4 },
  { supplier: "adum-hardware", sku: "PVC-110", unitPrice: 64, floorPrice: 60, availableQty: 80, leadDays: 1 },
  { supplier: "suame-cement", sku: "PVC-110", unitPrice: 61, floorPrice: 59, availableQty: 120, leadDays: 2 },

  { supplier: "adum-hardware", sku: "PNT-20W", unitPrice: 285, floorPrice: 270, availableQty: 60, leadDays: 2 },
  { supplier: "tema-wholesale", sku: "PNT-20W", unitPrice: 268, floorPrice: 262, availableQty: 200, leadDays: 5 },
  { supplier: "northern-star", sku: "PNT-20W", unitPrice: 275, floorPrice: 266, availableQty: 45, leadDays: 4 },

  { supplier: "takoradi-steel", sku: "NAIL-3", unitPrice: 415, floorPrice: 398, availableQty: 80, leadDays: 3 },
  { supplier: "adum-hardware", sku: "NAIL-3", unitPrice: 430, floorPrice: 410, availableQty: 40, leadDays: 1 },
  { supplier: "tema-wholesale", sku: "NAIL-3", unitPrice: 405, floorPrice: 400, availableQty: 25, leadDays: 5 },
];

export const SHOWCASE_SETTINGS: WorldSettings = {
  inventorySource: "internal",
  strategy: "best_value",
  weights: DEFAULT_WEIGHTS,
  approvalMode: "threshold",
  autoApproveLimit: 20000,
  autonomousMaxPurchase: 50000,
  dailySpendCap: 0,
  autoApproveDelaySeconds: 8,
  autoReceive: true,
  simDaySeconds: 6,
  stepDelayMs: 2500,
  negotiationEnabled: true,
  reraiseCooldownSeconds: 120,
  currency: "GHS",
};

export const SANDBOX_SETTINGS: WorldSettings = {
  ...SHOWCASE_SETTINGS,
  approvalMode: "human",
  autoReceive: false,
  stepDelayMs: 2000,
};

export function mergeSettings(raw: unknown, base: WorldSettings): WorldSettings {
  const r = (raw && typeof raw === "object" ? raw : {}) as Partial<WorldSettings>;
  const merged = { ...base, ...r, weights: { ...base.weights, ...(r.weights ?? {}) } };
  // Settings saved before approval modes existed: limit 0 meant "always ask".
  if (r.approvalMode === undefined && r.autoApproveLimit !== undefined) {
    merged.approvalMode = r.autoApproveLimit > 0 ? "threshold" : "human";
  }
  return merged;
}

// Shared domain types. Everything in src/domain is pure: no database, no AI, no I/O.

export const RUN_STATES = [
  "low_stock_detected",
  "replenishment_requested",
  "sourcing_suppliers",
  "rfqs_generated",
  "quotations_received",
  "evaluating_quotations",
  "negotiating",
  "awaiting_approval",
  "approved",
  "rejected",
  "purchase_order_created",
  "awaiting_goods_receipt",
  "goods_received",
  "inventory_updated",
  "completed",
  "failed",
  "cancelled",
] as const;
export type RunState = (typeof RUN_STATES)[number];

export type RunStatus = "active" | "completed" | "rejected" | "failed" | "cancelled";

export type Strategy = "best_value" | "lowest_price" | "fastest_delivery";

export interface ScoringWeights {
  price: number;
  delivery: number;
  availability: number;
}

/** Human in the loop: always ask, ask above a threshold, or act alone within budget. */
export type ApprovalMode = "human" | "threshold" | "autonomous";

/** Where items come from. Internal = Nabira's own inventory (the default). */
export type InventorySource = "internal" | "zoho_inventory" | "csv";

export interface WorldSettings {
  inventorySource: InventorySource;
  strategy: Strategy;
  weights: ScoringWeights;
  approvalMode: ApprovalMode;
  /** threshold mode: purchases at or under this total are approved by policy. */
  autoApproveLimit: number;
  /** autonomous mode: purchases above this need a person. 0 = no per-purchase cap. */
  autonomousMaxPurchase: number;
  /** Any automatic approval that would push today's spend over this needs a person. 0 = no cap. */
  dailySpendCap: number;
  /** Seconds a run sits in awaiting_approval before the policy approves it (so viewers see the gate). */
  autoApproveDelaySeconds: number;
  /** When true a simulated receiving clerk confirms delivery once the lead time has elapsed. */
  autoReceive: boolean;
  /** One supplier lead-time day lasts this many real seconds. */
  simDaySeconds: number;
  /** Real milliseconds between workflow steps, so each step is visible on the canvas. */
  stepDelayMs: number;
  negotiationEnabled: boolean;
  /** After a run is rejected or fails, wait this long before raising the same item again. */
  reraiseCooldownSeconds: number;
  currency: string;
}

export interface Item {
  id: string;
  sku: string;
  name: string;
  unit: string;
  availableQty: number;
  reorderPoint: number;
  targetLevel: number;
  consumptionQty: number;
  currency: string;
}

export interface ReplenishmentRequest {
  item_id: string;
  item_name: string;
  sku: string;
  unit: string;
  current_quantity: number;
  reorder_point: number;
  target_quantity: number;
  recommended_purchase_quantity: number;
  source: "inventory_agent";
  status: "pending_procurement";
  detected_at: string;
}

export interface SupplierOffer {
  supplierId: string;
  supplierCode: string;
  supplierName: string;
  supplierStatus: "approved" | "on_hold" | "blocked";
  sku: string;
  unitPrice: number;
  floorPrice: number;
  availableQty: number;
  leadDays: number;
  currency: string;
}

/** A quote as the Procurement Agent understood it (after parsing the supplier's message). */
export interface ParsedQuote {
  supplierId: string;
  unitPrice: number;
  availableQty: number;
  leadDays: number;
  currency: string;
  terms?: string;
}

export interface ScoredQuote extends ParsedQuote {
  totalPrice: number;
  canFulfil: boolean;
  score: { price: number; delivery: number; availability: number; total: number } | null;
  rank: number | null;
  excludedReason?: string;
}

export interface Recommendation {
  strategy: Strategy;
  weights: ScoringWeights;
  requestedQty: number;
  ranked: ScoredQuote[];
  winner: ScoredQuote | null;
  cheapest: ScoredQuote | null;
  fastest: ScoredQuote | null;
  reasons: string[];
}

// Typed client for the Nabira HTTP API (docs/05-api.md).

import type { WorldSettings } from "@/domain/types";
import type { AgentDefinition } from "@/agents/definitions";

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

export async function api<T>(path: string, init?: { method?: string; body?: unknown }): Promise<T> {
  const res = await fetch(path, {
    method: init?.method ?? "GET",
    headers: init?.body !== undefined ? { "content-type": "application/json" } : undefined,
    body: init?.body !== undefined ? JSON.stringify(init.body) : undefined,
    cache: "no-store",
  });
  const json = await res.json().catch(() => null);
  if (!res.ok) {
    throw new ApiError(res.status, json?.error?.code ?? "error", json?.error?.message ?? `Request failed (${res.status})`);
  }
  return json as T;
}

export interface WorldSummary {
  id: string;
  kind: "showcase" | "sandbox";
  name: string;
  sim_running: boolean;
  tick_interval_ms: number;
  tick_count: number;
  last_tick_at: string | null;
  expires_at: string | null;
  settings: WorldSettings;
  stats: Partial<Record<"consumed" | "lost_sales" | "runs_started" | "runs_completed" | "pos_created" | "spend" | "savings", number>>;
  counts: { items: number; below_reorder: number; active_runs: number; pending_approvals: number; awaiting_receipt: number; purchase_orders: number; last_event_id: number | null };
}

export type StockStatus = "healthy" | "low" | "out" | "replenishing";

export interface Item {
  id: string;
  sku: string;
  name: string;
  category: string | null;
  unit: string;
  source: "internal" | "csv" | "zoho";
  external_id: string | null;
  source_qty: number;
  available_qty: number;
  reorder_point: number;
  target_level: number;
  consumption_qty: number;
  unit_cost: number | null;
  currency: string;
  status: StockStatus;
  days_of_cover: number | null;
  active_run: { id: string; run_number: number; state: string } | null;
  last_synced_at: string | null;
  updated_at: string;
}

export interface ItemDetail extends Item {
  raw: unknown;
  consumption: { id: number; consumed_qty: number; requested_qty: number; qty_before: number; qty_after: number; created_at: string }[];
  runs: { id: string; run_number: number; state: string; status: string; started_at: string; completed_at: string | null }[];
  adjustments: { id: number; delta: number; qty_before: number; qty_after: number; reason: string; note: string | null; actor: string; created_at: string }[];
}

export interface LiveEvent {
  id: number;
  run_id: string | null;
  at: string;
  actor: string;
  kind: string;
  from_node: string | null;
  to_node: string | null;
  label: string;
  detail: string | null;
  data: Record<string, unknown>;
  level: "info" | "success" | "warning" | "error";
}

export interface RunListItem {
  id: string;
  run_number: number;
  state: string;
  status: "active" | "completed" | "rejected" | "failed" | "cancelled";
  strategy: string;
  started_at: string;
  completed_at: string | null;
  state_entered_at: string;
  last_error: string | null;
  request: { recommended_purchase_quantity: number; current_quantity: number; reorder_point: number; target_quantity: number };
  item_name: string;
  sku: string;
  unit: string;
  supplier_name: string | null;
  total: number | null;
  savings: number | null;
  approval_route: "auto" | "human" | null;
}

export interface ScoredQuote {
  supplierId: string;
  unitPrice: number;
  availableQty: number;
  leadDays: number;
  totalPrice: number;
  canFulfil: boolean;
  rank: number | null;
  score: { price: number; delivery: number; availability: number; total: number } | null;
  excludedReason?: string;
}

export interface Quote {
  id: string;
  supplier_id: string;
  supplier_name: string;
  supplier_code: string;
  round: number;
  raw_text: string;
  unit_price: number | null;
  total_price: number | null;
  available_qty: number | null;
  lead_days: number | null;
  currency: string;
  terms: string | null;
  parsed_by: "ai" | "rules" | null;
  parse_ok: boolean;
  score: { price?: number; delivery?: number; availability?: number; total?: number; can_fulfil?: boolean; excluded?: string } | null;
  rank: number | null;
  is_simulated: boolean;
  received_at: string;
}

export interface PurchaseOrder {
  id: string;
  po_number: string;
  supplier_id: string;
  quantity: number;
  unit_price: number;
  total_amount: number;
  currency: string;
  status: "draft" | "issued" | "received" | "cancelled";
  is_simulated: boolean;
  external_system: string | null;
  external_po_id: string | null;
  external_error: string | null;
  expected_at: string | null;
  received_qty: number | null;
  received_at: string | null;
  created_at: string;
  supplier_name?: string;
  item_name?: string;
  unit?: string;
  run_number?: number;
  run_id?: string;
}

export interface RunDetail {
  id: string;
  run_number: number;
  state: string;
  status: RunListItem["status"];
  strategy: string;
  item: { id: string; name: string; sku: string; unit: string };
  request: RunListItem["request"] & { item_name: string; detected_at: string };
  recommendation: {
    strategy: string;
    weights: { price: number; delivery: number; availability: number };
    requestedQty: number;
    ranked: ScoredQuote[];
    winner: ScoredQuote | null;
    cheapest: ScoredQuote | null;
    fastest: ScoredQuote | null;
    reasons: string[];
    savings?: number;
    route?: "auto" | "human";
    routeReason?: string;
  } | null;
  recommended_supplier: { id: string; name: string } | null;
  ai: { explanation?: { key: string; text: string; model: string } };
  started_at: string;
  completed_at: string | null;
  state_entered_at: string;
  last_error: string | null;
  transitions: { from_state: string | null; to_state: string; actor: string; at: string }[];
  rfqs: { id: string; supplier_id: string; supplier_name: string; requested_qty: number; message: string; status: string; sent_at: string; is_simulated: boolean }[];
  quotes: Quote[];
  approvals: { decision: string; decided_by: string; reason: string | null; decided_at: string }[];
  purchase_order: PurchaseOrder | null;
  events: LiveEvent[];
}

export interface Supplier {
  id: string;
  code: string;
  name: string;
  location: string | null;
  contact_email: string | null;
  phone: string | null;
  source: string;
  is_simulated: boolean;
  status: "approved" | "on_hold" | "blocked";
  rating: number;
  tone: string | null;
  terms: string | null;
  offers: { sku: string; item_name: string | null; unit: string | null; unit_price: number; available_qty: number; lead_days: number; currency: string }[];
  quotes: number;
  times_ranked_first: number;
  orders: number;
  spend: number;
}

export interface AgentStats {
  events_last_hour: number;
  events_total: number;
  last_event: { label: string; at: string } | null;
}

export type AgentWithStats = AgentDefinition & { stats: AgentStats };

export interface AgentDetail extends AgentWithStats {
  policy: Pick<WorldSettings, "approvalMode" | "autoApproveLimit" | "autonomousMaxPurchase" | "dailySpendCap" | "strategy" | "weights" | "negotiationEnabled" | "currency"> | null;
}

export const w = (worldId: string, path = "") => `/api/w/${worldId}${path}`;

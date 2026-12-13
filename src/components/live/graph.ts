// Live canvas model: fixed layout, edge routing, event → edge mapping and node
// status derived from the focused run. Pure functions; React lives elsewhere.

import type { NodeStatus } from "@/components/ui";
import type { LiveEvent, RunDetail, Supplier, WorldSummary } from "@/lib/api";
import { duration, money, qty } from "@/lib/format";
import { PIPELINE, pipelineIndex } from "@/domain/stateMachine";
import type { RunState } from "@/domain/types";

export const NODE_W = 212;
export const ROW_H = 34;

export const POS = {
  simulator: { x: 0, y: 10 },
  stock: { x: 0, y: 190 },
  inventory: { x: 262, y: 100 },
  procurement: { x: 524, y: 86 },
  suppliers: { x: 790, y: 0 },
  approver: { x: 524, y: 300 },
};

export const LANES = [
  { id: "lane:demand", label: "Demand", x: POS.simulator.x },
  { id: "lane:inventory", label: "Inventory", x: POS.inventory.x },
  { id: "lane:procurement", label: "Procurement", x: POS.procurement.x },
  { id: "lane:suppliers", label: "Suppliers", x: POS.suppliers.x },
];

export function matrixHeight(n: number): number {
  return 58 + Math.max(n, 1) * ROW_H;
}

export function erpPosition(supplierCount: number) {
  return { x: POS.suppliers.x + 10, y: Math.max(300, POS.suppliers.y + matrixHeight(supplierCount) + 44) };
}

// ---------------------------------------------------------------- edges

export interface EdgeSpec {
  id: string;
  source: string;
  sourceHandle: string;
  target: string;
  targetHandle: string;
  offset?: number;
  label?: string;
}

export function edgeSpecs(supplierCodes: string[]): EdgeSpec[] {
  return [
    { id: "sim-stock", source: "source:simulator", sourceHandle: "b", target: "system:inventory", targetHandle: "t", label: "sales" },
    { id: "stock-inv", source: "system:inventory", sourceHandle: "out", target: "agent:inventory", targetHandle: "in" },
    { id: "inv-proc", source: "agent:inventory", sourceHandle: "out", target: "agent:procurement", targetHandle: "in", label: "handoff" },
    ...supplierCodes.map((code) => ({ id: `proc-sup:${code}`, source: "agent:procurement", sourceHandle: "out", target: "suppliers", targetHandle: `in-${code}` })),
    { id: "proc-appr", source: "agent:procurement", sourceHandle: "b", target: "human:approver", targetHandle: "t", label: "approval" },
    { id: "appr-erp", source: "human:approver", sourceHandle: "out", target: "system:erp", targetHandle: "in", label: "order" },
    { id: "erp-sup", source: "system:erp", sourceHandle: "tout", target: "suppliers", targetHandle: "bin", label: "PO" },
    { id: "sup-stock", source: "suppliers", sourceHandle: "bout", target: "system:inventory", targetHandle: "bin", offset: 170, label: "deliveries" },
  ];
}

export interface Pulse {
  key: string;
  edgeId: string;
  reverse: boolean;
  color: string;
  until: number;
}

/** Which drawn edge an event travels along, and in which direction. */
export function edgeForEvent(e: Pick<LiveEvent, "from_node" | "to_node">): { edgeId: string; reverse: boolean } | null {
  const f = e.from_node;
  const t = e.to_node;
  if (!f || !t || f === t) return null;
  const sup = (n: string) => (n.startsWith("supplier:") ? n.slice(9) : null);
  if (f === "agent:procurement" && sup(t)) return { edgeId: `proc-sup:${sup(t)}`, reverse: false };
  if (sup(f) && t === "agent:procurement") return { edgeId: `proc-sup:${sup(f)}`, reverse: true };
  if (f === "system:erp" && sup(t)) return { edgeId: "erp-sup", reverse: false };
  if (sup(f) && t === "system:inventory") return { edgeId: "sup-stock", reverse: false };
  const pair = `${f}|${t}`;
  const map: Record<string, [string, boolean]> = {
    "source:simulator|system:inventory": ["sim-stock", false],
    "system:inventory|agent:inventory": ["stock-inv", false],
    "agent:inventory|agent:procurement": ["inv-proc", false],
    "agent:procurement|human:approver": ["proc-appr", false],
    "human:approver|agent:procurement": ["proc-appr", true],
    // the order is placed after approval: drawn along approver → ERP
    "agent:procurement|system:erp": ["appr-erp", false],
    "system:erp|system:inventory": ["sup-stock", false],
  };
  const hit = map[pair];
  return hit ? { edgeId: hit[0], reverse: hit[1] } : null;
}

export function pulseColor(e: Pick<LiveEvent, "kind" | "level">): string {
  if (e.level === "error") return "var(--danger)";
  if (["handoff", "negotiation_sent", "negotiation_reply", "changes_requested"].includes(e.kind)) return "var(--accent)";
  if (["approved", "goods_received", "stock_updated", "run_completed"].includes(e.kind)) return "var(--success)";
  if (["approval_requested", "stockout", "low_stock_detected"].includes(e.kind)) return "var(--warning)";
  return "var(--info)";
}

// ---------------------------------------------------------------- node status

export interface NodeView {
  status: NodeStatus;
  meta?: string;
  detail?: string;
}

const SETS: Record<string, readonly RunState[]> = {
  "agent:inventory": ["low_stock_detected"],
  "agent:procurement": ["replenishment_requested", "sourcing_suppliers", "rfqs_generated", "quotations_received", "evaluating_quotations", "negotiating"],
  "human:approver": ["awaiting_approval"],
  "system:erp": ["approved", "purchase_order_created", "awaiting_goods_receipt"],
  "system:inventory": ["goods_received", "inventory_updated"],
};

const ORDER: RunState[] = [
  "low_stock_detected",
  "replenishment_requested",
  "sourcing_suppliers",
  "rfqs_generated",
  "quotations_received",
  "evaluating_quotations",
  "negotiating",
  "awaiting_approval",
  "approved",
  "purchase_order_created",
  "awaiting_goods_receipt",
  "goods_received",
  "inventory_updated",
  "completed",
];

function span(run: RunDetail, states: readonly RunState[], now: number): number | null {
  const t = run.transitions;
  const startIdx = t.findIndex((x) => states.includes(x.to_state as RunState));
  if (startIdx < 0) return null;
  const start = new Date(t[startIdx].at).getTime();
  const end = t.slice(startIdx + 1).find((x) => !states.includes(x.to_state as RunState));
  return (end ? new Date(end.at).getTime() : now) - start;
}

/** Where the run stopped, for failed/rejected runs: the last non-terminal state. */
function lastLiveState(run: RunDetail): RunState | null {
  for (let i = run.transitions.length - 1; i >= 0; i--) {
    const s = run.transitions[i].to_state as RunState;
    if (ORDER.includes(s)) return s;
  }
  return null;
}

export function nodeViews(run: RunDetail | null | undefined, now: number): Record<string, NodeView> {
  const out: Record<string, NodeView> = {};
  if (!run) return out;
  const terminalBad = run.status === "failed" || run.status === "rejected" || run.status === "cancelled";
  const current = (terminalBad ? lastLiveState(run) : (run.state as RunState)) ?? "low_stock_detected";
  const curIdx = run.status === "completed" ? ORDER.length : ORDER.indexOf(current);

  for (const [node, states] of Object.entries(SETS)) {
    const idxs = states.map((s) => ORDER.indexOf(s));
    const ms = span(run, states, now);
    const meta = ms === null ? undefined : duration(ms);
    let status: NodeStatus;
    if (states.includes(current) && run.status === "active") {
      status = current === "awaiting_approval" || current === "awaiting_goods_receipt" ? "waiting" : "running";
    } else if (states.includes(current) && terminalBad) {
      status = "failed";
    } else if (curIdx > Math.max(...idxs)) {
      status = "done";
    } else {
      status = terminalBad ? "idle" : "queued";
    }
    out[node] = { status, meta };
  }
  // the approver failed if the run was rejected there
  if (run.status === "rejected") out["human:approver"] = { status: "failed", meta: "Rejected" };
  return out;
}

export function pipelineFor(run: RunDetail | null | undefined): { index: number; status: NodeStatus } {
  if (!run) return { index: -1, status: "idle" };
  if (run.status === "completed") return { index: PIPELINE.length, status: "done" };
  const live = run.status === "active" ? (run.state as RunState) : null;
  const idx = pipelineIndex((live ?? run.transitions.at(-2)?.to_state ?? "low_stock_detected") as RunState);
  if (run.status !== "active") return { index: idx, status: "failed" };
  return { index: idx, status: run.state === "awaiting_approval" || run.state === "awaiting_goods_receipt" ? "waiting" : "running" };
}

export interface SupplierRow {
  code: string;
  name: string;
  status: NodeStatus;
  detail: string;
  selected: boolean;
}

export function supplierRows(suppliers: Supplier[], run: RunDetail | null | undefined): SupplierRow[] {
  return suppliers.map((s) => {
    const base = { code: s.code, name: s.name, selected: false };
    if (!run) return { ...base, status: "idle" as NodeStatus, detail: "" };
    const rfq = run.rfqs.find((r) => r.supplier_id === s.id);
    if (!rfq) return { ...base, status: "idle" as NodeStatus, detail: "not stocked" };
    const quotes = run.quotes.filter((q) => q.supplier_id === s.id);
    const r1 = quotes.find((q) => q.round === 1);
    const r2 = quotes.find((q) => q.round === 2);
    const selected = run.recommended_supplier?.id === s.id;
    if (!r1) return { ...base, status: "running" as NodeStatus, detail: "RFQ sent…" };
    if (!r1.parse_ok || r1.unit_price === null) return { ...base, status: "queued" as NodeStatus, detail: r1.parsed_by ? "Reply unreadable" : "Reply received…" };
    if (r1.score?.can_fulfil === false)
      return { ...base, status: "queued" as NodeStatus, detail: `Only ${qty(r1.available_qty)} available` };
    const price = r2?.unit_price ?? r1.unit_price;
    const was = r2 && r2.unit_price !== r1.unit_price ? ` (was ${r1.unit_price})` : "";
    return {
      ...base,
      selected,
      status: "done" as NodeStatus,
      detail: `${money(price, r1.currency).replace(".00", "")}${was} · ${r1.lead_days}d`,
    };
  });
}

export function stockSummary(summary: WorldSummary | undefined): string {
  if (!summary) return "";
  const c = summary.counts;
  return `${c.items} items · ${c.below_reorder} at reorder point`;
}

export function money(n: number | null | undefined, currency = "GHS"): string {
  if (n === null || n === undefined || Number.isNaN(Number(n))) return "—";
  return `${currency} ${Number(n).toLocaleString("en-GH", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

export function qty(n: number | null | undefined): string {
  if (n === null || n === undefined) return "—";
  const v = Number(n);
  return Number.isInteger(v) ? v.toLocaleString("en-GH") : v.toLocaleString("en-GH", { maximumFractionDigits: 2 });
}

export function duration(ms: number): string {
  if (ms < 0) ms = 0;
  const s = Math.floor(ms / 1000);
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}m ${s % 60}s`;
  const h = Math.floor(m / 60);
  return `${h}h ${m % 60}m`;
}

export function ago(iso: string | null | undefined, now = Date.now()): string {
  if (!iso) return "—";
  const ms = now - new Date(iso).getTime();
  if (ms < 5000) return "just now";
  return `${duration(ms).split(" ")[0]} ago`;
}

export function clock(iso: string): string {
  return new Date(iso).toLocaleTimeString([], { hour12: false });
}

export function stateLabel(state: string): string {
  return (
    {
      low_stock_detected: "Low stock detected",
      replenishment_requested: "Handed to procurement",
      sourcing_suppliers: "Finding suppliers",
      rfqs_generated: "Waiting for quotes",
      quotations_received: "Reading quotes",
      evaluating_quotations: "Comparing quotes",
      negotiating: "Negotiating",
      awaiting_approval: "Awaiting approval",
      approved: "Approved",
      rejected: "Rejected",
      purchase_order_created: "Ordering",
      awaiting_goods_receipt: "Awaiting delivery",
      goods_received: "Goods received",
      inventory_updated: "Restocking",
      completed: "Completed",
      failed: "Failed",
      cancelled: "Cancelled",
    } as Record<string, string>
  )[state] ?? state;
}

export const ACTOR_LABEL: Record<string, string> = {
  simulator: "Consumption Simulator",
  inventory_agent: "Inventory Agent",
  procurement_agent: "Procurement Agent",
  workflow_engine: "Workflow Engine",
  policy: "Approval policy",
  human: "Person",
  supplier: "Supplier",
  erp: "ERP",
};

export function strategyLabel(s: string): string {
  return s === "lowest_price" ? "Lowest price" : s === "fastest_delivery" ? "Fastest delivery" : "Best overall value";
}

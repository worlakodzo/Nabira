import type { RunState, RunStatus } from "./types";

/** Every legal transition. The engine refuses anything not listed here. */
export const TRANSITIONS: Record<RunState, readonly RunState[]> = {
  low_stock_detected: ["replenishment_requested", "cancelled"],
  replenishment_requested: ["sourcing_suppliers", "cancelled"],
  sourcing_suppliers: ["rfqs_generated", "failed", "cancelled"],
  rfqs_generated: ["quotations_received", "failed", "cancelled"],
  quotations_received: ["evaluating_quotations", "failed", "cancelled"],
  evaluating_quotations: ["negotiating", "awaiting_approval", "failed", "cancelled"],
  negotiating: ["evaluating_quotations", "awaiting_approval", "failed", "cancelled"],
  // changes_requested sends a run back to evaluation with a new strategy
  awaiting_approval: ["approved", "rejected", "evaluating_quotations", "cancelled"],
  approved: ["purchase_order_created", "failed"],
  rejected: [],
  purchase_order_created: ["awaiting_goods_receipt", "failed"],
  awaiting_goods_receipt: ["goods_received", "cancelled"],
  goods_received: ["inventory_updated", "failed"],
  inventory_updated: ["completed"],
  completed: [],
  failed: [],
  cancelled: [],
};

export function canTransition(from: RunState, to: RunState): boolean {
  return TRANSITIONS[from].includes(to);
}

export function assertTransition(from: RunState, to: RunState): void {
  if (!canTransition(from, to)) throw new InvalidTransitionError(from, to);
}

export class InvalidTransitionError extends Error {
  constructor(
    readonly from: RunState,
    readonly to: RunState,
  ) {
    super(`Illegal workflow transition ${from} → ${to}`);
  }
}

/** The run status a state implies. */
export function statusForState(state: RunState): RunStatus {
  switch (state) {
    case "completed":
      return "completed";
    case "rejected":
      return "rejected";
    case "failed":
      return "failed";
    case "cancelled":
      return "cancelled";
    default:
      return "active";
  }
}

/** States that wait for something outside the engine's clock (a person, a delivery). */
export const WAITING_STATES: readonly RunState[] = ["awaiting_approval", "awaiting_goods_receipt"];

/** The pipeline shown as the segmented progress bar on the canvas. */
export const PIPELINE: readonly { key: string; label: string; states: readonly RunState[] }[] = [
  { key: "detect", label: "Detect", states: ["low_stock_detected", "replenishment_requested"] },
  { key: "source", label: "Source", states: ["sourcing_suppliers"] },
  { key: "rfq", label: "RFQs", states: ["rfqs_generated"] },
  { key: "quotes", label: "Quotes", states: ["quotations_received", "evaluating_quotations"] },
  { key: "negotiate", label: "Negotiate", states: ["negotiating"] },
  { key: "approve", label: "Approve", states: ["awaiting_approval", "approved"] },
  { key: "order", label: "Order", states: ["purchase_order_created", "awaiting_goods_receipt"] },
  { key: "receive", label: "Receive", states: ["goods_received", "inventory_updated", "completed"] },
];

export function pipelineIndex(state: RunState): number {
  return PIPELINE.findIndex((p) => p.states.includes(state));
}

// The three workers on the canvas, as shown on the Agents pages.
//
// How they actually run (docs/02-architecture.md "Agents: code and AI"):
//  - Every workflow step below (`tools`) is deterministic engine code. Claude does not
//    choose or call these; the workflow engine runs them in order.
//  - Claude (Opus 5.5 on Bedrock) is used only where `aiUses` says: reading supplier
//    quotes, wording the negotiation message, the recommendation note, and "Try it" chat.
//  - `instructions` is the system prompt for this agent's "Try it" chat.

export type AgentId = "inventory" | "procurement" | "simulator";

/** A workflow step the engine runs for this agent (deterministic code, not called by the model). */
export interface AgentTool {
  name: string;
  description: string;
  access: "read" | "write";
  /** Writes that the approval policy gates. */
  gated?: boolean;
  /** Where it's implemented. */
  implementedBy: string;
  input: Record<string, string>;
}

export interface AgentTrigger {
  type: "condition" | "handoff" | "tick" | "manual";
  label: string;
  detail: string;
}

export interface AgentHandoff {
  to: AgentId | "human";
  label: string;
  payload: string;
}

export interface AgentDefinition {
  id: AgentId;
  name: string;
  kind: "ai" | "deterministic";
  role: string;
  description: string;
  /** canvas node id + the event actor this agent writes as */
  node: string;
  actor: string;
  /** One line on how this agent runs. */
  runs: string;
  /** Exactly where Claude is involved for this agent. Empty = never. */
  aiUses: { what: string; when: string; fallback: string }[];
  /** System prompt for the "Try it" chat. */
  instructions: string;
  examples: string[];
  /** Workflow steps, run by the engine in order. */
  tools: AgentTool[];
  triggers: AgentTrigger[];
  handoffs: AgentHandoff[];
}

export const AGENTS: AgentDefinition[] = [
  {
    id: "inventory",
    name: "Inventory Agent",
    kind: "ai",
    role: "Inventory manager",
    description: "Watches stock levels, spots items at their reorder point and hands a precise replenishment request to procurement.",
    node: "agent:inventory",
    actor: "inventory_agent",
    runs: "Deterministic engine code on every tick. Claude is not involved in detecting shortages or deciding quantities.",
    aiUses: [{ what: "Answers questions in \"Try it\"", when: "Only when someone asks", fallback: "Chat is unavailable when AI is off" }],
    instructions: [
      "You are the Inventory Agent for a small business. You watch stock levels in the active inventory source and make sure nothing runs out.",
      "",
      "How you work:",
      "- An item needs replenishment only when its available quantity is at or below its reorder point. The workflow engine checks this; you never decide it yourself.",
      "- The quantity to buy is always target level minus available quantity, calculated by the engine. Never invent or round stock figures.",
      "- When an item needs stock, you hand a structured replenishment request to the Procurement Agent through the workflow engine. You never contact suppliers or create purchase orders.",
      "- When you explain a decision, quote the actual numbers: available, reorder point, target, quantity requested, days of cover.",
      "- If data looks wrong (negative stock, target below reorder point), say so instead of guessing.",
    ].join("\n"),
    examples: ["Why are we restocking cement?", "Which items will run out first?", "What is the days of cover for paint?"],
    tools: [
      { name: "list_items", description: "All items in the active inventory source with stock, thresholds and status", access: "read", implementedBy: "queries.listItems", input: {} },
      { name: "get_item", description: "One item with its consumption history, adjustments and runs", access: "read", implementedBy: "queries.itemDetail", input: { item_id: "uuid" } },
      { name: "check_reorder", description: "Is available ≤ reorder point? (deterministic)", access: "read", implementedBy: "domain/replenishment.needsReplenishment", input: { item_id: "uuid" } },
      { name: "calculate_replenishment", description: "target level − available quantity (deterministic)", access: "read", implementedBy: "domain/replenishment.replenishmentQuantity", input: { item_id: "uuid" } },
      { name: "create_replenishment_request", description: "Open a replenishment run and hand it to procurement. One active run per item.", access: "write", implementedBy: "engine.evaluateInventory", input: { item_id: "uuid" } },
      { name: "record_stock_update", description: "Add received goods to stock after a confirmed receipt", access: "write", implementedBy: "engine.updateInventory", input: { run_id: "uuid" } },
    ],
    triggers: [
      { type: "tick", label: "Every tick", detail: "Checks every active item after each simulated sale" },
      { type: "condition", label: "Stock ≤ reorder point", detail: "Opens a run unless one is active or the item is in its re-raise cooldown" },
      { type: "handoff", label: "Goods received", detail: "Updates stock when a delivery is confirmed" },
    ],
    handoffs: [
      {
        to: "procurement",
        label: "Replenishment request",
        payload: "{ item_id, item_name, sku, unit, current_quantity, reorder_point, target_quantity, recommended_purchase_quantity, source, status, detected_at }",
      },
    ],
  },
  {
    id: "procurement",
    name: "Procurement Agent",
    kind: "ai",
    role: "Purchasing officer",
    description: "Finds suppliers, sends RFQs, reads their replies, negotiates once, recommends the best offer and places the order after approval.",
    node: "agent:procurement",
    actor: "procurement_agent",
    runs: "Deterministic engine code, step by step. Claude reads supplier replies and writes text; the engine makes every decision.",
    aiUses: [
      { what: "Reads each supplier's reply into price, quantity, lead time and terms (strict schema)", when: "Every quote, in the \"Quotes\" step", fallback: "Rules parser (also after the hourly AI budget)" },
      { what: "Words the one negotiation message (must quote both prices exactly)", when: "Only if the best offer isn't the cheapest", fallback: "Fixed template" },
      { what: "Writes the \"Procurement Agent's note\" explaining the recommendation", when: "When someone opens the run page (cached)", fallback: "Note not shown" },
      { what: "Answers questions in \"Try it\"", when: "Only when someone asks", fallback: "Chat is unavailable when AI is off" },
    ],
    instructions: [
      "You are the Procurement Agent. You receive replenishment requests from the Inventory Agent and buy the stock at the best value.",
      "",
      "How you work:",
      "- Request quotations from every supplier that stocks the item and is not blocked.",
      "- Read each supplier's reply exactly as written and extract unit price, quantity available, delivery lead time and payment terms. If a value is not in the message, leave it empty; never guess.",
      "- Only suppliers that can supply the full quantity are ranked. The ranking is calculated by the engine from price, delivery and availability; you explain it, you do not change it.",
      "- If the best-ranked supplier is not the cheapest, ask it once, politely, to improve its price, citing the competing offer. Never invent competing offers.",
      "- Every purchase goes through the approval policy. You never create a purchase order without an approval record.",
      "- All suppliers in this demo are simulated. Say so when it matters; never claim to have contacted a real business.",
    ].join("\n"),
    examples: ["Why did you pick Suame Cement Depot?", "How much did negotiation save this week?", "Which supplier is fastest for roofing sheets?"],
    tools: [
      { name: "find_suppliers", description: "Suppliers with an offer for the SKU that are not blocked", access: "read", implementedBy: "engine.sourceSuppliers", input: { sku: "string" } },
      { name: "send_rfq", description: "Send a request for quotation (simulated)", access: "write", implementedBy: "engine.sendRfqs", input: { run_id: "uuid", supplier_id: "uuid" } },
      { name: "read_quote", description: "Extract price, quantity, lead time and terms from a supplier's reply. Uses Claude (schema-validated), falls back to the rules parser", access: "read", implementedBy: "agents/quoteParsing.parseSupplierQuote", input: { quote_id: "uuid" } },
      { name: "rank_quotes", description: "Deterministic weighted ranking for the run's strategy", access: "read", implementedBy: "domain/scoring.rankQuotes", input: { run_id: "uuid" } },
      { name: "negotiate", description: "One counter-offer to the recommended supplier. Claude words the message; the price the supplier accepts is calculated by the engine", access: "write", implementedBy: "engine.negotiate", input: { run_id: "uuid" } },
      { name: "request_approval", description: "Route the purchase through the approval policy", access: "write", implementedBy: "engine.enterApproval", input: { run_id: "uuid" } },
      { name: "create_purchase_order", description: "Create the PO (simulated, or a draft in the connected ERP). Exactly one per run.", access: "write", gated: true, implementedBy: "engine.createPurchaseOrder", input: { run_id: "uuid" } },
    ],
    triggers: [
      { type: "handoff", label: "Replenishment request", detail: "Starts when the Inventory Agent hands over a run" },
      { type: "manual", label: "Request changes", detail: "Re-ranks with another strategy when the approver asks" },
    ],
    handoffs: [
      { to: "human", label: "Approval request", payload: "{ run_id, supplier, quantity, unit_price, total, route, reason, ranking }" },
      { to: "inventory", label: "Goods received", payload: "{ run_id, received_qty }" },
    ],
  },
  {
    id: "simulator",
    name: "Consumption Simulator",
    kind: "deterministic",
    role: "Customer demand",
    description: "Stands in for customers: sells stock on a fixed rotation so the agents have something to react to. Not AI.",
    node: "source:simulator",
    actor: "simulator",
    runs: "Deterministic engine code on every tick while demand is on.",
    aiUses: [],
    instructions: [
      "Deterministic. Not an AI agent.",
      "Each tick sells `consumption qty` units of the next item in SKU order (round-robin).",
      "Stock never goes below zero: a sale larger than what's left consumes what remains and records a lost sale.",
      "With a connected inventory it changes only Nabira's simulated balance, never the external system's stock.",
    ].join("\n"),
    examples: [],
    tools: [
      { name: "consume", description: "Sell one item's consumption quantity", access: "write", implementedBy: "engine.consume", input: { item_id: "uuid (optional)", qty: "number (optional)" } },
    ],
    triggers: [
      { type: "tick", label: "Every tick while running", detail: "Start and pause from the Live page or Settings" },
      { type: "manual", label: "Sell once", detail: "One sale of a chosen item, on demand" },
    ],
    handoffs: [],
  },
];

/** The read-only tools Claude may call in "Try it" chat (src/server/agents/chat.ts). Same set for both agents. */
export const CHAT_TOOLS: { name: string; description: string }[] = [
  { name: "list_items", description: "Items in the active inventory with stock, thresholds, days of cover and status" },
  { name: "list_runs", description: "Replenishment runs: item, quantity, state, supplier, total, savings" },
  { name: "get_run", description: "One run in full: request, every quote with score and rank, negotiation, approval, purchase order" },
  { name: "list_suppliers", description: "Suppliers with location, status, price list and order history" },
  { name: "get_overview", description: "KPIs and the world's approval policy and ranking settings" },
];

export function getAgent(id: string): AgentDefinition | undefined {
  return AGENTS.find((a) => a.id === id);
}

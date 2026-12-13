// "Try it": ask an agent a question. The agent answers from this world's live data
// through read-only tools; it cannot change anything.

import { z } from "zod";
import { betaZodTool } from "@anthropic-ai/sdk/helpers/beta/zod";
import type { AgentDefinition } from "@/agents/definitions";
import { listItems, listPurchaseOrders, listRuns, listSuppliers, runDetail, worldSummary } from "../queries";
import { query } from "../db";
import { aiModel, claude } from "./ai";

export interface ChatTurn {
  role: "user" | "assistant";
  content: string;
}

const MAX_TOOL_ROUNDS = 6;

/** Compact, model-friendly views of the read models (no internal ids it doesn't need). */
function tools(worldId: string) {
  return [
    betaZodTool({
      name: "list_items",
      description: "All items in the active inventory with stock on hand, reorder point, target level, days of cover and status.",
      inputSchema: z.object({}),
      run: async () =>
        JSON.stringify(
          (await listItems(worldId)).map((i) => ({
            sku: i.sku,
            name: i.name,
            unit: i.unit,
            on_hand: i.available_qty,
            reorder_point: i.reorder_point,
            target: i.target_level,
            days_of_cover: i.days_of_cover,
            status: i.status,
            active_run: i.active_run?.run_number ?? null,
            unit_cost_ghs: i.unit_cost,
          })),
        ),
    }),
    betaZodTool({
      name: "list_runs",
      description: "Replenishment runs (newest first): item, quantity, state, chosen supplier, total in GHS and negotiated savings.",
      inputSchema: z.object({
        status: z.enum(["active", "completed", "rejected", "failed"]).optional().describe("Only runs with this status."),
      }),
      run: async ({ status }) =>
        JSON.stringify(
          (await listRuns(worldId, { status, limit: 25 })).map((r) => ({
            run: r.run_number,
            item: r.item_name,
            sku: r.sku,
            qty: r.request.recommended_purchase_quantity,
            unit: r.unit,
            state: r.state,
            status: r.status,
            supplier: r.supplier_name,
            total_ghs: r.total,
            saved_ghs: r.savings,
            approval: r.approval_route,
            started_at: r.started_at,
          })),
        ),
    }),
    betaZodTool({
      name: "get_run",
      description: "One run in full: the request, every supplier quote (price, quantity, lead time, score, rank, excluded reason), negotiation, approval and purchase order.",
      inputSchema: z.object({ run_number: z.number().int().describe("The run number, e.g. 7 for run #7.") }),
      run: async ({ run_number }) => {
        const [row] = await query<{ id: string }>(`select id from public.runs where world_id = $1 and run_number = $2`, [worldId, run_number]);
        if (!row) return `No run #${run_number} in this world.`;
        const r = await runDetail(worldId, row.id);
        if (!r) return `No run #${run_number}.`;
        return JSON.stringify({
          run: r.run_number,
          item: r.item.name,
          state: r.state,
          strategy: r.strategy,
          request: r.request,
          recommendation: r.recommendation && {
            supplier: r.recommended_supplier?.name,
            reasons: r.recommendation.reasons,
            savings_ghs: r.recommendation.savings ?? 0,
            approval_route: r.recommendation.route,
            approval_reason: r.recommendation.routeReason,
          },
          quotes: r.quotes.map((q) => ({
            supplier: q.supplier_name,
            round: q.round,
            unit_price: q.unit_price,
            total: q.total_price,
            available: q.available_qty,
            lead_days: q.lead_days,
            terms: q.terms,
            read_by: q.parsed_by,
            score: q.score,
            rank: q.rank,
          })),
          approvals: r.approvals,
          purchase_order: r.purchase_order && { number: r.purchase_order.po_number, status: r.purchase_order.status, total: r.purchase_order.total_amount },
        });
      },
    }),
    betaZodTool({
      name: "list_suppliers",
      description: "Suppliers (all simulated) with location, status, rating, what they sell at what price and lead time, and order history.",
      inputSchema: z.object({}),
      run: async () =>
        JSON.stringify(
          (await listSuppliers(worldId)).map((s) => ({
            name: s.name,
            location: s.location,
            status: s.status,
            rating: s.rating,
            payment_terms: s.terms,
            offers: s.offers.map((o) => ({ sku: o.sku, unit_price: o.unit_price, available: o.available_qty, lead_days: o.lead_days })),
            orders: s.orders,
            spend_ghs: s.spend,
          })),
        ),
    }),
    betaZodTool({
      name: "get_overview",
      description: "This world's KPIs (spend, negotiated savings, lost sales, counts) and its approval policy and ranking settings.",
      inputSchema: z.object({}),
      run: async () => {
        const w = await worldSummary(worldId);
        if (!w) return "World not found.";
        const pos = await listPurchaseOrders(worldId);
        return JSON.stringify({
          shop: w.name,
          kpis: w.stats,
          counts: w.counts,
          policy: {
            approval_mode: w.settings.approvalMode,
            auto_approve_limit_ghs: w.settings.autoApproveLimit,
            autonomous_max_purchase_ghs: w.settings.autonomousMaxPurchase,
            daily_spend_cap_ghs: w.settings.dailySpendCap,
            strategy: w.settings.strategy,
            weights: w.settings.weights,
            negotiation: w.settings.negotiationEnabled,
          },
          recent_purchase_orders: pos.slice(0, 10).map((p) => ({ po: p.po_number, supplier: p.supplier_name, item: p.item_name, total: p.total_amount, status: p.status })),
        });
      },
    }),
  ];
}

function systemPrompt(agent: AgentDefinition): string {
  return [
    agent.instructions,
    "",
    "You are answering a person in the \"Try it\" panel of the Nabira app.",
    "- Answer from the tools' data only. Look things up before answering; never guess numbers.",
    "- You can only read. If asked to approve, buy, change settings or contact a supplier, explain that this happens in the app (Purchasing, Settings) under the approval policy.",
    "- The shop, suppliers and prices are a fictional demo; say so if it matters.",
    "- Be brief: 2–5 sentences or a short list. Amounts in GHS with two decimals.",
  ].join("\n");
}

export async function askAgent(worldId: string, agent: AgentDefinition, history: ChatTurn[]): Promise<{ reply: string; toolCalls: string[] }> {
  const toolCalls: string[] = [];
  const runner = claude().beta.messages.toolRunner({
    model: aiModel(),
    max_tokens: 6000,
    output_config: { effort: "low" },
    system: systemPrompt(agent),
    tools: tools(worldId),
    max_iterations: MAX_TOOL_ROUNDS,
    messages: history.map((t) => ({ role: t.role, content: t.content })),
  });
  for await (const message of runner) {
    for (const block of message.content) if (block.type === "tool_use") toolCalls.push(block.name);
  }
  const final = await runner.done();
  if (final.stop_reason === "refusal") return { reply: "I can't help with that one. Try asking about stock, runs, quotes or suppliers.", toolCalls };
  const reply = final.content
    .flatMap((b) => (b.type === "text" ? [b.text] : []))
    .join("")
    .trim();
  return { reply: reply || "I couldn't put an answer together. Try rephrasing the question.", toolCalls };
}

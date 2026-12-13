import type { NextRequest } from "next/server";
import { handle, HttpError, ok, resolveWorld } from "@/server/http";
import { query } from "@/server/db";
import { runDetail } from "@/server/queries";
import { aiEnabled, aiModel } from "@/server/agents/ai";
import { explainRecommendation } from "@/server/agents/writing";
import { rateLimit } from "@/server/rateLimit";
import type { Recommendation } from "@/domain/types";

/**
 * The Procurement Agent's plain-language note on a recommendation. Generated once per
 * recommendation and cached on the run (it is regenerated if the winner changes).
 */
export const POST = handle(async (req: NextRequest, ctx: RouteContext<"/api/w/[world]/runs/[runId]/explain">) => {
  const { world, runId } = await ctx.params;
  const worldId = await resolveWorld(req, world, "read");
  const run = await runDetail(worldId, runId);
  if (!run) throw new HttpError(404, "Run not found", "not_found");
  const rec = run.recommendation as (Recommendation & { savings?: number; route?: string; routeReason?: string }) | null;
  if (!rec?.winner) return ok({ text: null, reason: "no_recommendation" });

  const decision = run.approvals.at(-1)?.decision ?? null;
  const key = `${rec.winner.supplierId}:${rec.winner.unitPrice}:${rec.strategy}:${decision ?? "pending"}`;
  const cached = run.ai?.explanation as { key: string; text: string; model: string } | undefined;
  if (cached?.key === key) return ok({ text: cached.text, model: cached.model, cached: true });
  if (!aiEnabled()) return ok({ text: null, reason: "ai_disabled" });

  await rateLimit(req, "explain", 120);
  const nameOf = (id: string) => run.quotes.find((q) => q.supplier_id === id)?.supplier_name ?? "a supplier";
  const text = await explainRecommendation({
    itemName: run.item.name,
    unit: run.item.unit,
    qty: rec.requestedQty,
    strategy: rec.strategy,
    weights: rec.weights,
    winner: {
      name: nameOf(rec.winner.supplierId),
      unitPrice: rec.winner.unitPrice,
      total: rec.winner.totalPrice,
      leadDays: rec.winner.leadDays,
      available: rec.winner.availableQty,
      score: rec.winner.score?.total ?? 0,
    },
    others: rec.ranked
      .filter((q) => q.supplierId !== rec.winner!.supplierId)
      .map((q) => ({ name: nameOf(q.supplierId), unitPrice: q.unitPrice, total: q.totalPrice, leadDays: q.leadDays, available: q.availableQty, score: q.score?.total ?? null, excluded: q.excludedReason })),
    savings: rec.savings ?? 0,
    route: rec.route ?? null,
    routeReason: rec.routeReason ?? null,
    stage: run.status !== "active" ? run.status : decision ? `${decision.replace("_", " ")}, order in progress` : "awaiting approval",
  });
  if (!text) return ok({ text: null, reason: "unavailable" });
  await query(`update public.runs set ai = ai || jsonb_build_object('explanation', $2::jsonb) where id = $1`, [
    runId,
    JSON.stringify({ key, text, model: aiModel(), at: new Date().toISOString() }),
  ]);
  return ok({ text, model: aiModel(), cached: false });
});

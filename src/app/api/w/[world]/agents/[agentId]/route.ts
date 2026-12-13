import type { NextRequest } from "next/server";
import { handle, HttpError, ok, resolveWorld } from "@/server/http";
import { getAgent } from "@/agents/definitions";
import { agentStats, worldSummary } from "@/server/queries";

export const GET = handle(async (req: NextRequest, ctx: RouteContext<"/api/w/[world]/agents/[agentId]">) => {
  const { world, agentId } = await ctx.params;
  const worldId = await resolveWorld(req, world, "read");
  const agent = getAgent(agentId);
  if (!agent) throw new HttpError(404, "Agent not found", "not_found");
  const [stats, summary] = await Promise.all([agentStats(worldId), worldSummary(worldId)]);
  return ok({
    ...agent,
    stats: stats[agent.actor] ?? { events_last_hour: 0, events_total: 0, last_event: null },
    // the world's live policy, shown on the Permissions page
    policy: summary
      ? {
          approvalMode: summary.settings.approvalMode,
          autoApproveLimit: summary.settings.autoApproveLimit,
          autonomousMaxPurchase: summary.settings.autonomousMaxPurchase,
          dailySpendCap: summary.settings.dailySpendCap,
          strategy: summary.settings.strategy,
          weights: summary.settings.weights,
          negotiationEnabled: summary.settings.negotiationEnabled,
          currency: summary.settings.currency,
        }
      : null,
  });
});

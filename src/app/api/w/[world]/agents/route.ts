import type { NextRequest } from "next/server";
import { handle, ok, resolveWorld } from "@/server/http";
import { AGENTS } from "@/agents/definitions";
import { agentStats } from "@/server/queries";

/** The agents with live stats for this world. */
export const GET = handle(async (req: NextRequest, ctx: RouteContext<"/api/w/[world]/agents">) => {
  const worldId = await resolveWorld(req, (await ctx.params).world, "read");
  const stats = await agentStats(worldId);
  return ok({ agents: AGENTS.map((a) => ({ ...a, stats: stats[a.actor] ?? { events_last_hour: 0, events_total: 0, last_event: null } })) });
});

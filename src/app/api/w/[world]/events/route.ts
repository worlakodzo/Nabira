import type { NextRequest } from "next/server";
import { z } from "zod";
import { handle, ok, resolveWorld } from "@/server/http";
import { listEvents } from "@/server/queries";

const Q = z.object({
  after: z.coerce.number().int().min(0).optional(),
  before: z.coerce.number().int().min(1).optional(),
  run_id: z.uuid().optional(),
  actor: z.enum(["simulator", "inventory_agent", "procurement_agent", "workflow_engine", "policy", "human", "supplier", "erp"]).optional(),
  limit: z.coerce.number().int().min(1).max(500).default(100),
});

/** The live feed. Poll with ?after=<last id>; first load without it returns the latest page. */
export const GET = handle(async (req: NextRequest, ctx: RouteContext<"/api/w/[world]/events">) => {
  const worldId = await resolveWorld(req, (await ctx.params).world, "read");
  const q = Q.parse(Object.fromEntries(req.nextUrl.searchParams));
  const events = await listEvents(worldId, { after: q.after, before: q.before, runId: q.run_id, actor: q.actor, limit: q.limit });
  const cursor = events.length ? events[events.length - 1].id : (q.after ?? 0);
  return ok({ events, cursor });
});

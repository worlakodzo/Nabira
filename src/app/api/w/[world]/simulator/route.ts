import type { NextRequest } from "next/server";
import { z } from "zod";
import { body, handle, ok, resolveWorld } from "@/server/http";
import { query } from "@/server/db";
import { tick } from "@/server/engine/engine";
import { resetWorld } from "@/server/worlds";
import { worldSummary } from "@/server/queries";

const Action = z.discriminatedUnion("action", [
  z.object({ action: z.literal("start") }),
  z.object({ action: z.literal("pause") }),
  z.object({ action: z.literal("reset") }),
  z.object({ action: z.literal("consume_once"), item_id: z.uuid(), qty: z.number().positive().max(100000).optional() }),
  z.object({ action: z.literal("step") }),
]);

export const POST = handle(async (req: NextRequest, ctx: RouteContext<"/api/w/[world]/simulator">) => {
  const worldId = await resolveWorld(req, (await ctx.params).world, "write");
  const input = await body(req, Action);
  switch (input.action) {
    case "start":
    case "pause":
      await query(`update public.worlds set sim_running = $2 where id = $1`, [worldId, input.action === "start"]);
      break;
    case "reset":
      await resetWorld(worldId);
      break;
    case "consume_once": {
      const item = await query(`select id from public.items where id = $1 and world_id = $2`, [input.item_id, worldId]);
      if (!item.length) return ok({ error: { code: "not_found", message: "Item not found" } }, { status: 404 });
      await tick(worldId, { consumeItemId: input.item_id, consumeQty: input.qty });
      break;
    }
    case "step":
      await tick(worldId, { force: true, skipConsumption: true });
      break;
  }
  return ok(await worldSummary(worldId));
});

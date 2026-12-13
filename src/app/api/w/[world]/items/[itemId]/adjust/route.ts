import type { NextRequest } from "next/server";
import { z } from "zod";
import { body, handle, ok, resolveWorld } from "@/server/http";
import { itemDetail } from "@/server/queries";
import { ADJUSTMENT_REASONS, adjustStock } from "@/server/inventory";

const Adjust = z
  .object({
    delta: z.number().refine((n) => n !== 0, "must not be zero").refine((n) => Math.abs(n) <= 1_000_000, "too large"),
    reason: z.enum(ADJUSTMENT_REASONS),
    note: z.string().trim().max(200).optional(),
  })
  .strict();

/** Manual stock change on an internal item (count correction, damage, …). */
export const POST = handle(async (req: NextRequest, ctx: RouteContext<"/api/w/[world]/items/[itemId]/adjust">) => {
  const { world, itemId } = await ctx.params;
  const worldId = await resolveWorld(req, world, "write");
  await adjustStock(worldId, itemId, await body(req, Adjust), "You");
  return ok(await itemDetail(worldId, itemId));
});

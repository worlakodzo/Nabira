import type { NextRequest } from "next/server";
import { z } from "zod";
import { body, handle, HttpError, ok, resolveWorld } from "@/server/http";
import { itemDetail } from "@/server/queries";
import { archiveItem, updateItem } from "@/server/inventory";

type Ctx = RouteContext<"/api/w/[world]/items/[itemId]">;

export const GET = handle(async (req: NextRequest, ctx: Ctx) => {
  const { world, itemId } = await ctx.params;
  const worldId = await resolveWorld(req, world, "read");
  const item = await itemDetail(worldId, itemId);
  if (!item) throw new HttpError(404, "Item not found", "not_found");
  return ok(item);
});

const Patch = z
  .object({
    name: z.string().trim().min(1).max(120),
    unit: z.string().trim().min(1).max(20),
    category: z.string().trim().max(40).nullable(),
    unit_cost: z.number().positive().max(10_000_000),
    reorder_point: z.number().min(0).max(1_000_000),
    target_level: z.number().positive().max(1_000_000),
    consumption_qty: z.number().min(0).max(1_000_000),
  })
  .partial()
  .strict();

/** Thresholds on any item; name/unit/category/cost only on internal items. Never written to an ERP. */
export const PATCH = handle(async (req: NextRequest, ctx: Ctx) => {
  const { world, itemId } = await ctx.params;
  const worldId = await resolveWorld(req, world, "write");
  await updateItem(worldId, itemId, await body(req, Patch));
  return ok(await itemDetail(worldId, itemId));
});

/** Archive an internal item (history is kept). */
export const DELETE = handle(async (req: NextRequest, ctx: Ctx) => {
  const { world, itemId } = await ctx.params;
  const worldId = await resolveWorld(req, world, "write");
  await archiveItem(worldId, itemId);
  return ok({ archived: true });
});

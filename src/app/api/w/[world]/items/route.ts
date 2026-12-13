import type { NextRequest } from "next/server";
import { z } from "zod";
import { body, handle, HttpError, ok, resolveWorld } from "@/server/http";
import { itemDetail, listItems, worldSummary } from "@/server/queries";
import { createItem } from "@/server/inventory";

/** Items of the world's active inventory source (archived items hidden). */
export const GET = handle(async (req: NextRequest, ctx: RouteContext<"/api/w/[world]/items">) => {
  const worldId = await resolveWorld(req, (await ctx.params).world, "read");
  return ok({ items: await listItems(worldId) });
});

const NewItem = z
  .object({
    sku: z.string().trim().min(1).max(40).regex(/^[A-Za-z0-9._-]+$/, "letters, digits, . _ - only"),
    name: z.string().trim().min(1).max(120),
    unit: z.string().trim().min(1).max(20),
    category: z.string().trim().max(40).optional(),
    quantity: z.number().min(0).max(1_000_000),
    reorder_point: z.number().min(0).max(1_000_000),
    target_level: z.number().positive().max(1_000_000),
    unit_cost: z.number().positive().max(10_000_000),
    consumption_qty: z.number().min(0).max(1_000_000).optional(),
  })
  .strict();

/** Add an item to the internal inventory. */
export const POST = handle(async (req: NextRequest, ctx: RouteContext<"/api/w/[world]/items">) => {
  const worldId = await resolveWorld(req, (await ctx.params).world, "write");
  const summary = await worldSummary(worldId);
  if (summary?.settings.inventorySource !== "internal")
    throw new HttpError(409, "Items can only be added when the internal inventory is the active source.", "conflict");
  const input = await body(req, NewItem);
  const id = await createItem(worldId, input, "You");
  return ok(await itemDetail(worldId, id), { status: 201 });
});

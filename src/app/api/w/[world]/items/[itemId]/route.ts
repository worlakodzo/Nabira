import type { NextRequest } from "next/server";
import { z } from "zod";
import { body, handle, HttpError, ok, resolveWorld } from "@/server/http";
import { query } from "@/server/db";
import { itemDetail } from "@/server/queries";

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
    reorder_point: z.number().min(0).max(1_000_000),
    target_level: z.number().min(0).max(1_000_000),
    consumption_qty: z.number().min(0).max(1_000_000),
  })
  .partial()
  .strict();

/** Thresholds are Nabira's own settings; they never write back to the ERP. */
export const PATCH = handle(async (req: NextRequest, ctx: Ctx) => {
  const { world, itemId } = await ctx.params;
  const worldId = await resolveWorld(req, world, "write");
  const input = await body(req, Patch);
  const [current] = await query(`select reorder_point, target_level from public.items where id = $1 and world_id = $2`, [itemId, worldId]);
  if (!current) throw new HttpError(404, "Item not found", "not_found");
  const reorder = input.reorder_point ?? Number(current.reorder_point);
  const target = input.target_level ?? Number(current.target_level);
  if (target <= reorder) throw new HttpError(400, "Target level must be above the reorder point", "invalid_request");
  await query(
    `update public.items set reorder_point = $3, target_level = $4,
            consumption_qty = coalesce($5, consumption_qty), updated_at = now()
      where id = $1 and world_id = $2`,
    [itemId, worldId, reorder, target, input.consumption_qty ?? null],
  );
  return ok(await itemDetail(worldId, itemId));
});

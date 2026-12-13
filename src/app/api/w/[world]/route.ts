import type { NextRequest } from "next/server";
import { z } from "zod";
import { body, handle, HttpError, ok, resolveWorld } from "@/server/http";
import { query } from "@/server/db";
import { worldSummary } from "@/server/queries";

export const GET = handle(async (req: NextRequest, ctx: RouteContext<"/api/w/[world]">) => {
  const worldId = await resolveWorld(req, (await ctx.params).world, "read");
  const summary = await worldSummary(worldId);
  if (!summary) throw new HttpError(404, "World not found", "not_found");
  return ok(summary);
});

const SettingsPatch = z
  .object({
    strategy: z.enum(["best_value", "lowest_price", "fastest_delivery"]),
    weights: z
      .object({ price: z.number().min(0).max(1), delivery: z.number().min(0).max(1), availability: z.number().min(0).max(1) })
      .refine((w) => Math.abs(w.price + w.delivery + w.availability - 1) < 0.001, "weights must add up to 1"),
    autoApproveLimit: z.number().min(0).max(1_000_000),
    autoApproveDelaySeconds: z.number().min(0).max(120),
    autoReceive: z.boolean(),
    simDaySeconds: z.number().min(1).max(600),
    stepDelayMs: z.number().min(0).max(30_000),
    negotiationEnabled: z.boolean(),
    reraiseCooldownSeconds: z.number().min(0).max(86400),
  })
  .partial()
  .strict();

const Patch = z.object({ settings: SettingsPatch.optional(), tick_interval_ms: z.number().int().min(1000).max(60000).optional() }).strict();

export const PATCH = handle(async (req: NextRequest, ctx: RouteContext<"/api/w/[world]">) => {
  const worldId = await resolveWorld(req, (await ctx.params).world, "write");
  const input = await body(req, Patch);
  if (input.settings) await query(`update public.worlds set settings = settings || $2::jsonb where id = $1`, [worldId, JSON.stringify(input.settings)]);
  if (input.tick_interval_ms) await query(`update public.worlds set tick_interval_ms = $2 where id = $1`, [worldId, input.tick_interval_ms]);
  return ok(await worldSummary(worldId));
});

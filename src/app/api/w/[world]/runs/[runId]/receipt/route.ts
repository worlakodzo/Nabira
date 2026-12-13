import type { NextRequest } from "next/server";
import { z } from "zod";
import { body, handle, ok, resolveWorld } from "@/server/http";
import { confirmReceipt } from "@/server/engine/engine";
import { runDetail } from "@/server/queries";

const Receipt = z.object({ received_qty: z.number().positive().max(1_000_000).optional() }).strict();

export const POST = handle(async (req: NextRequest, ctx: RouteContext<"/api/w/[world]/runs/[runId]/receipt">) => {
  const { world, runId } = await ctx.params;
  const worldId = await resolveWorld(req, world, "write");
  const input = await body(req, Receipt);
  await confirmReceipt(worldId, runId, input.received_qty ?? null, "You");
  return ok(await runDetail(worldId, runId));
});

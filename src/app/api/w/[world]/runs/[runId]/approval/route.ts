import type { NextRequest } from "next/server";
import { z } from "zod";
import { body, handle, ok, resolveWorld } from "@/server/http";
import { decideApproval } from "@/server/engine/engine";
import { runDetail } from "@/server/queries";

const Decision = z.discriminatedUnion("decision", [
  z.object({ decision: z.literal("approved"), reason: z.string().max(500).optional() }),
  z.object({ decision: z.literal("rejected"), reason: z.string().max(500).optional() }),
  z.object({
    decision: z.literal("changes_requested"),
    strategy: z.enum(["best_value", "lowest_price", "fastest_delivery"]),
    reason: z.string().max(500).optional(),
  }),
]);

export const POST = handle(async (req: NextRequest, ctx: RouteContext<"/api/w/[world]/runs/[runId]/approval">) => {
  const { world, runId } = await ctx.params;
  const worldId = await resolveWorld(req, world, "write");
  const input = await body(req, Decision);
  await decideApproval(worldId, runId, {
    decision: input.decision,
    reason: input.reason,
    decidedBy: "visitor",
    strategy: input.decision === "changes_requested" ? input.strategy : undefined,
  });
  return ok(await runDetail(worldId, runId));
});

import type { NextRequest } from "next/server";
import { handle, ok, resolveWorld } from "@/server/http";
import { tick } from "@/server/engine/engine";

/**
 * The lazy clock. Pages call this every few seconds while open; the engine only
 * advances when the world's tick interval has elapsed, so any number of viewers
 * produce one tick. Allowed on the showcase: it only moves time forward.
 */
export const POST = handle(async (req: NextRequest, ctx: RouteContext<"/api/w/[world]/tick">) => {
  const worldId = await resolveWorld(req, (await ctx.params).world, "read");
  return ok(await tick(worldId));
});

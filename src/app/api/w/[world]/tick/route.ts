import type { NextRequest } from "next/server";
import { handle, ok, resolveWorld } from "@/server/http";
import { tick } from "@/server/engine/engine";
import { maybeAutoSync } from "@/server/connectors/zoho/service";
import { SHOWCASE_ID } from "@/server/worlds";

/**
 * The lazy clock. Pages call this every few seconds while open; the engine only
 * advances when the world's tick interval has elapsed, so any number of viewers
 * produce one tick. Allowed on the showcase: it only moves time forward.
 */
export const POST = handle(async (req: NextRequest, ctx: RouteContext<"/api/w/[world]/tick">) => {
  const worldId = await resolveWorld(req, (await ctx.params).world, "read");
  const result = await tick(worldId);
  // A connected Zoho org is re-read every ZOHO_SYNC_MINUTES, on the back of the showcase's ticks.
  if (result.ticked && worldId === SHOWCASE_ID) await maybeAutoSync(worldId);
  return ok(result);
});

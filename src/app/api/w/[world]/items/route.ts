import type { NextRequest } from "next/server";
import { handle, ok, resolveWorld } from "@/server/http";
import { listItems } from "@/server/queries";

export const GET = handle(async (req: NextRequest, ctx: RouteContext<"/api/w/[world]/items">) => {
  const worldId = await resolveWorld(req, (await ctx.params).world, "read");
  return ok({ items: await listItems(worldId) });
});

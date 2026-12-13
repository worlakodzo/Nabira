import type { NextRequest } from "next/server";
import { handle, ok, resolveWorld } from "@/server/http";
import { listSuppliers } from "@/server/queries";

export const GET = handle(async (req: NextRequest, ctx: RouteContext<"/api/w/[world]/suppliers">) => {
  const worldId = await resolveWorld(req, (await ctx.params).world, "read");
  return ok({ suppliers: await listSuppliers(worldId) });
});

import type { NextRequest } from "next/server";
import { handle, ok, resolveWorld } from "@/server/http";
import { listPurchaseOrders } from "@/server/queries";

export const GET = handle(async (req: NextRequest, ctx: RouteContext<"/api/w/[world]/purchase-orders">) => {
  const worldId = await resolveWorld(req, (await ctx.params).world, "read");
  return ok({ purchase_orders: await listPurchaseOrders(worldId) });
});

import type { NextRequest } from "next/server";
import { z } from "zod";
import { handle, ok, resolveWorld } from "@/server/http";
import { listRuns } from "@/server/queries";

const Q = z.object({
  status: z.enum(["active", "completed", "rejected", "failed", "cancelled"]).optional(),
  limit: z.coerce.number().int().min(1).max(200).default(50),
});

export const GET = handle(async (req: NextRequest, ctx: RouteContext<"/api/w/[world]/runs">) => {
  const worldId = await resolveWorld(req, (await ctx.params).world, "read");
  const q = Q.parse(Object.fromEntries(req.nextUrl.searchParams));
  return ok({ runs: await listRuns(worldId, q) });
});

import type { NextRequest } from "next/server";
import { handle, HttpError, ok, resolveWorld } from "@/server/http";
import { runDetail } from "@/server/queries";

export const GET = handle(async (req: NextRequest, ctx: RouteContext<"/api/w/[world]/runs/[runId]">) => {
  const { world, runId } = await ctx.params;
  const worldId = await resolveWorld(req, world, "read");
  const run = await runDetail(worldId, runId);
  if (!run) throw new HttpError(404, "Run not found", "not_found");
  return ok(run);
});

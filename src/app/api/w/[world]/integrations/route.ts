import type { NextRequest } from "next/server";
import { handle, ok, resolveWorld } from "@/server/http";
import { query } from "@/server/db";
import { worldSummary } from "@/server/queries";

/** Connector status for this world: internal (always on), Zoho Inventory, CSV. */
export const GET = handle(async (req: NextRequest, ctx: RouteContext<"/api/w/[world]/integrations">) => {
  const worldId = await resolveWorld(req, (await ctx.params).world, "read");
  const [summary, rows, counts] = await Promise.all([
    worldSummary(worldId),
    query(`select provider, status, external_org_name, last_synced_at, last_sync_result, last_error from public.integrations where world_id = $1`, [worldId]),
    query(`select source, count(*)::int as n from public.items where world_id = $1 and archived_at is null group by source`, [worldId]),
  ]);
  const n = (src: string) => counts.find((c) => c.source === src)?.n ?? 0;
  const row = (p: string) => rows.find((r) => r.provider === p);
  const zoho = row("zoho_inventory");
  const csv = row("csv");
  return ok({
    active_source: summary?.settings.inventorySource ?? "internal",
    integrations: [
      { provider: "internal", status: "connected", items: n("internal") },
      {
        provider: "zoho_inventory",
        status: zoho?.status ?? "disconnected",
        configured: !!process.env.ZOHO_CLIENT_ID,
        org_name: zoho?.external_org_name ?? null,
        last_synced_at: zoho?.last_synced_at ?? null,
        last_sync_result: zoho?.last_sync_result ?? null,
        last_error: zoho?.last_error ?? null,
        items: n("zoho"),
      },
      {
        provider: "csv",
        status: csv?.status ?? "disconnected",
        file: csv?.external_org_name ?? null,
        last_synced_at: csv?.last_synced_at ?? null,
        last_sync_result: csv?.last_sync_result ?? null,
        items: n("csv"),
      },
    ],
  });
});

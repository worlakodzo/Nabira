import type { NextRequest } from "next/server";
import { z } from "zod";
import { body, handle, HttpError, ok } from "@/server/http";
import { requireOwner } from "@/server/owner";
import { query } from "@/server/db";
import { SHOWCASE_ID } from "@/server/worlds";

const Input = z.object({ source: z.enum(["internal", "zoho_inventory"]) }).strict();

/** Owner only: choose the showcase's inventory source (Zoho must be connected; no active runs). */
export const POST = handle(async (req: NextRequest) => {
  await requireOwner();
  const { source } = await body(req, Input);
  if (source === "zoho_inventory") {
    const [z] = await query(`select status from public.integrations where world_id = $1 and provider = 'zoho_inventory'`, [SHOWCASE_ID]);
    if (z?.status !== "connected") throw new HttpError(409, "Connect Zoho Inventory first.", "conflict");
  }
  const [active] = await query(`select count(*)::int as n from public.runs where world_id = $1 and status = 'active'`, [SHOWCASE_ID]);
  if (active.n > 0) throw new HttpError(409, "Wait for the showcase's active runs to finish, then switch.", "conflict");
  await query(`update public.worlds set settings = settings || jsonb_build_object('inventorySource', $2::text) where id = $1`, [SHOWCASE_ID, source]);
  return ok({ source });
});

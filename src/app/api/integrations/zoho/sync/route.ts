import { handle, ok } from "@/server/http";
import { requireOwner } from "@/server/owner";
import { syncZoho } from "@/server/connectors/zoho/service";
import { SHOWCASE_ID } from "@/server/worlds";

/** Owner only: sync items and vendors from Zoho now. */
export const POST = handle(async () => {
  await requireOwner();
  return ok(await syncZoho(SHOWCASE_ID));
});

import { handle, ok } from "@/server/http";
import { requireOwner } from "@/server/owner";
import { disconnectZoho } from "@/server/connectors/zoho/service";
import { SHOWCASE_ID } from "@/server/worlds";

/** Owner only: revoke, forget the tokens, archive Zoho items, back to the internal inventory. */
export const DELETE = handle(async () => {
  await requireOwner();
  await disconnectZoho(SHOWCASE_ID);
  return ok({ disconnected: true });
});

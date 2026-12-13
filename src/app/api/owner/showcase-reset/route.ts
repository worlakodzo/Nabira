import { handle, ok } from "@/server/http";
import { requireOwner } from "@/server/owner";
import { resetWorld, SHOWCASE_ID } from "@/server/worlds";

/** Owner only: restore the showcase's demo items and suppliers (runs and orders are cleared). */
export const POST = handle(async () => {
  await requireOwner();
  await resetWorld(SHOWCASE_ID);
  return ok({ reset: true });
});

import { handle, ok } from "@/server/http";
import { currentOwner } from "@/server/owner";

/** Whether the signed-in user is a workspace owner, and whether Zoho is configured. */
export const GET = handle(async () => {
  const owner = await currentOwner();
  return ok({ owner, zoho_configured: !!(process.env.ZOHO_CLIENT_ID && process.env.ZOHO_CLIENT_SECRET && process.env.NABIRA_ENCRYPTION_KEY) });
});

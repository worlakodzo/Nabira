import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { handle } from "@/server/http";
import { requireOwner } from "@/server/owner";
import { sign } from "@/server/crypto";
import { authorizeUrl, redirectUri } from "@/server/connectors/zoho/client";
import { SHOWCASE_ID } from "@/server/worlds";

/** Owner only: start Zoho OAuth for the showcase world. */
export const GET = handle(async (req: NextRequest) => {
  const owner = await requireOwner();
  const state = sign({ world: SHOWCASE_ID, owner: owner.id, nonce: crypto.randomUUID() }, 600);
  return NextResponse.redirect(authorizeUrl(redirectUri(req), state));
});

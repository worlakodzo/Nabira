import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { verify } from "@/server/crypto";
import { currentOwner } from "@/server/owner";
import { exchangeCode, redirectUri } from "@/server/connectors/zoho/client";
import { connectZoho } from "@/server/connectors/zoho/service";

/**
 * Zoho redirects here with ?code&state&accounts-server. The signed state must match the
 * signed-in owner. Errors come back to the owner page as ?zoho_error=… (no tokens in URLs).
 */
export async function GET(req: NextRequest) {
  const back = (q: string) => NextResponse.redirect(new URL(`/owner?${q}`, req.nextUrl.origin));
  const p = req.nextUrl.searchParams;
  if (p.get("error")) return back(`zoho_error=${encodeURIComponent(p.get("error")!)}`);
  const state = verify<{ world: string; owner: string }>(p.get("state") ?? "");
  const owner = await currentOwner();
  if (!state || !owner || owner.id !== state.owner) return back("zoho_error=invalid_state");
  const code = p.get("code");
  if (!code) return back("zoho_error=missing_code");
  try {
    const tokens = await exchangeCode(code, redirectUri(req), p.get("accounts-server"));
    const { orgName, sync } = await connectZoho(state.world, tokens);
    return back(`zoho=connected&org=${encodeURIComponent(orgName)}&items=${sync.items}`);
  } catch (err) {
    console.error("[zoho] connect failed:", (err as Error).message);
    return back(`zoho_error=${encodeURIComponent((err as Error).message.slice(0, 160))}`);
  }
}

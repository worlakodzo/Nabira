// Zoho Inventory API client. Facts verified against Zoho's docs on 13 Dec 2026
// (docs/08-integrations.md "Zoho Inventory"); open questions are handled defensively.

export const ZOHO_SCOPES = [
  "ZohoInventory.items.READ",
  "ZohoInventory.contacts.READ",
  "ZohoInventory.purchaseorders.CREATE",
  "ZohoInventory.purchaseorders.READ",
  "ZohoInventory.settings.READ",
].join(",");

/** Accounts servers Zoho may send back in `accounts-server` (multi-DC). Anything else is refused. */
const ACCOUNTS_HOSTS = new Set([
  "accounts.zoho.com",
  "accounts.zoho.eu",
  "accounts.zoho.in",
  "accounts.zoho.com.au",
  "accounts.zoho.jp",
  "accounts.zohocloud.ca",
  "accounts.zoho.sa",
  "accounts.zoho.uk",
  "accounts.zoho.com.cn",
]);

/** Inventory API host for each accounts server (www.zohoapis.<dc>). */
const API_HOST: Record<string, string> = {
  "accounts.zoho.com": "https://www.zohoapis.com",
  "accounts.zoho.eu": "https://www.zohoapis.eu",
  "accounts.zoho.in": "https://www.zohoapis.in",
  "accounts.zoho.com.au": "https://www.zohoapis.com.au",
  "accounts.zoho.jp": "https://www.zohoapis.jp",
  "accounts.zohocloud.ca": "https://www.zohoapis.ca",
  "accounts.zoho.sa": "https://www.zohoapis.sa",
  "accounts.zoho.uk": "https://www.zohoapis.uk",
  "accounts.zoho.com.cn": "https://www.zohoapis.com.cn",
};

export function accountsServer(raw: string | null | undefined): string {
  const fallback = `https://${process.env.ZOHO_ACCOUNTS_DOMAIN ?? "accounts.zoho.com"}`;
  if (!raw) return fallback;
  try {
    const u = new URL(raw);
    if (u.protocol === "https:" && ACCOUNTS_HOSTS.has(u.hostname)) return `https://${u.hostname}`;
  } catch {
    /* fall through */
  }
  throw new ZohoError(400, "untrusted_accounts_server", `Refusing unknown Zoho accounts server ${raw}`);
}

export function apiBaseFor(accounts: string): string {
  return API_HOST[new URL(accounts).hostname] ?? "https://www.zohoapis.com";
}

export class ZohoError extends Error {
  constructor(
    readonly status: number,
    readonly code: string | number,
    message: string,
  ) {
    super(message);
  }
}

export interface ZohoTokens {
  access_token: string;
  refresh_token: string;
  expires_at: number; // epoch ms
  accounts_server: string;
  api_base: string;
  organization_id?: string;
}

type Fetch = typeof fetch;

function clientCreds() {
  const id = process.env.ZOHO_CLIENT_ID;
  const secret = process.env.ZOHO_CLIENT_SECRET;
  if (!id || !secret) throw new ZohoError(503, "not_configured", "Zoho is not configured (ZOHO_CLIENT_ID / ZOHO_CLIENT_SECRET).");
  return { id, secret };
}

/** Must match the redirect URI registered in the Zoho API console, per environment. */
export function redirectUri(req: { nextUrl: { origin: string } }): string {
  return process.env.ZOHO_REDIRECT_URI ?? `${req.nextUrl.origin}/api/integrations/zoho/callback`;
}

export function authorizeUrl(redirectUri: string, state: string): string {
  const { id } = clientCreds();
  const u = new URL(`https://${process.env.ZOHO_ACCOUNTS_DOMAIN ?? "accounts.zoho.com"}/oauth/v2/auth`);
  u.search = new URLSearchParams({
    response_type: "code",
    client_id: id,
    scope: process.env.ZOHO_SCOPES ?? ZOHO_SCOPES,
    redirect_uri: redirectUri,
    access_type: "offline",
    prompt: "consent",
    state,
  }).toString();
  return u.toString();
}

async function tokenCall(accounts: string, params: Record<string, string>, f: Fetch) {
  const res = await f(`${accounts}/oauth/v2/token`, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams(params).toString(),
    signal: AbortSignal.timeout(10000),
  });
  const json = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok || json.error || !json.access_token) {
    throw new ZohoError(res.status || 400, String(json.error ?? "token_error"), `Zoho token request failed: ${json.error ?? res.status}`);
  }
  return json as { access_token: string; refresh_token?: string; expires_in: number };
}

export async function exchangeCode(code: string, redirectUri: string, accountsServerRaw: string | null, f: Fetch = fetch): Promise<ZohoTokens> {
  const { id, secret } = clientCreds();
  const accounts = accountsServer(accountsServerRaw);
  const t = await tokenCall(accounts, { grant_type: "authorization_code", client_id: id, client_secret: secret, redirect_uri: redirectUri, code }, f);
  if (!t.refresh_token) throw new ZohoError(400, "no_refresh_token", "Zoho returned no refresh token; reconnect and approve offline access.");
  return { access_token: t.access_token, refresh_token: t.refresh_token, expires_at: Date.now() + t.expires_in * 1000, accounts_server: accounts, api_base: apiBaseFor(accounts) };
}

export async function refresh(tokens: ZohoTokens, f: Fetch = fetch): Promise<ZohoTokens> {
  const { id, secret } = clientCreds();
  const t = await tokenCall(tokens.accounts_server, { grant_type: "refresh_token", client_id: id, client_secret: secret, refresh_token: tokens.refresh_token }, f);
  return { ...tokens, access_token: t.access_token, expires_at: Date.now() + t.expires_in * 1000 };
}

export async function revoke(tokens: ZohoTokens, f: Fetch = fetch): Promise<void> {
  const { id, secret } = clientCreds();
  await f(`${tokens.accounts_server}/oauth/v2/revoke/token`, {
    method: "POST",
    headers: { authorization: `Basic ${Buffer.from(`${id}:${secret}`).toString("base64")}`, "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ token: tokens.refresh_token, token_type: "refresh_token" }).toString(),
    signal: AbortSignal.timeout(10000),
  }).catch(() => {});
}

/**
 * Calls the Inventory API with a fresh token, refreshing once on expiry or a 401.
 * `onTokens` persists refreshed tokens. Zoho errors look like { code, message }; code 0 = success.
 */
export class ZohoClient {
  constructor(
    private tokens: ZohoTokens,
    private onTokens: (t: ZohoTokens) => Promise<void>,
    private f: Fetch = fetch,
  ) {}

  private async token(force = false): Promise<string> {
    if (force || Date.now() > this.tokens.expires_at - 60_000) {
      this.tokens = await refresh(this.tokens, this.f);
      await this.onTokens(this.tokens);
    }
    return this.tokens.access_token;
  }

  async call<T>(method: "GET" | "POST", path: string, query: Record<string, string> = {}, body?: unknown, retried = false): Promise<T> {
    const q = new URLSearchParams(query);
    if (this.tokens.organization_id && !q.has("organization_id")) q.set("organization_id", this.tokens.organization_id);
    const url = `${this.tokens.api_base}/inventory/v1${path}${q.size ? `?${q}` : ""}`;
    const res = await this.f(url, {
      method,
      headers: { authorization: `Zoho-oauthtoken ${await this.token()}`, ...(body ? { "content-type": "application/json" } : {}) },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(10000),
    });
    if (res.status === 401 && !retried) {
      await this.token(true);
      return this.call<T>(method, path, query, body, true);
    }
    const json = (await res.json().catch(() => ({}))) as { code?: number; message?: string } & T;
    if (!res.ok || (json.code !== undefined && json.code !== 0)) {
      throw new ZohoError(res.status, json.code ?? res.status, json.message ?? `Zoho API ${res.status}`);
    }
    return json;
  }

  get current(): ZohoTokens {
    return this.tokens;
  }

  async organizations(): Promise<{ organization_id: string; name: string; currency_code?: string }[]> {
    const r = await this.call<{ organizations?: { organization_id: string; name: string; currency_code?: string }[] }>("GET", "/organizations");
    return r.organizations ?? [];
  }

  /** Every active item, all pages. */
  async items(): Promise<ZohoItem[]> {
    const out: ZohoItem[] = [];
    for (let page = 1; page <= 25; page++) {
      const r = await this.call<{ items?: ZohoItem[]; page_context?: { has_more_page?: boolean } }>("GET", "/items", { page: String(page), per_page: "200", filter_by: "Status.Active" });
      out.push(...(r.items ?? []));
      if (!r.page_context?.has_more_page) break;
    }
    return out;
  }

  /** Contacts are customers and vendors; the API has no vendor filter, so filter here. */
  async vendors(): Promise<ZohoContact[]> {
    const out: ZohoContact[] = [];
    for (let page = 1; page <= 25; page++) {
      const r = await this.call<{ contacts?: ZohoContact[]; page_context?: { has_more_page?: boolean } }>("GET", "/contacts", { page: String(page), per_page: "200", filter_by: "Status.Active" });
      out.push(...(r.contacts ?? []).filter((c) => c.contact_type === "vendor"));
      if (!r.page_context?.has_more_page) break;
    }
    return out;
  }

  async createPurchaseOrder(input: { vendorId: string; reference: string; lines: { itemId: string; quantity: number; rate: number }[] }) {
    const r = await this.call<{ purchaseorder?: { purchaseorder_id: string; purchaseorder_number: string; status?: string } }>(
      "POST",
      "/purchaseorders",
      {},
      {
        vendor_id: input.vendorId,
        reference_number: input.reference,
        notes: "Created by Nabira after approval (demo).",
        line_items: input.lines.map((l) => ({ item_id: l.itemId, quantity: l.quantity, rate: l.rate })),
      },
    );
    if (!r.purchaseorder?.purchaseorder_id) throw new ZohoError(502, "unexpected_response", "Zoho did not return the new purchase order.");
    return r.purchaseorder;
  }
}

export interface ZohoItem {
  item_id: string;
  name: string;
  sku?: string;
  unit?: string;
  status?: string;
  rate?: number;
  purchase_rate?: number;
  reorder_level?: number | string;
  stock_on_hand?: number | string;
  available_stock?: number | string;
  actual_available_stock?: number | string;
  locations?: { location_stock_on_hand?: number | string; location_available_stock?: number | string }[];
  [k: string]: unknown;
}

export interface ZohoContact {
  contact_id: string;
  contact_name: string;
  company_name?: string;
  contact_type?: string;
  email?: string;
  phone?: string;
  mobile?: string;
  [k: string]: unknown;
}

/** Stock on hand from whichever field this org's response has (Zoho's docs disagree). */
export function stockOf(item: ZohoItem): number | null {
  const num = (v: unknown) => (v === undefined || v === null || v === "" ? null : Number(v));
  for (const v of [item.available_stock, item.actual_available_stock, item.stock_on_hand]) {
    const n = num(v);
    if (n !== null && Number.isFinite(n)) return n;
  }
  if (item.locations?.length) {
    const sum = item.locations.reduce((s, l) => s + (num(l.location_available_stock ?? l.location_stock_on_hand) ?? 0), 0);
    return Number.isFinite(sum) ? sum : null;
  }
  return null;
}

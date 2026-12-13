// Zoho client against a fake Zoho (no network): token exchange, refresh-on-401,
// pagination, vendor filtering, PO payload, multi-DC safety, stock field fallbacks.

import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { ZohoClient, ZohoError, accountsServer, apiBaseFor, authorizeUrl, exchangeCode, stockOf, type ZohoTokens } from "./client";

type Call = { url: string; init?: RequestInit };

function fakeZoho(routes: (url: URL, init: RequestInit | undefined, calls: Call[]) => { status?: number; body: unknown } | undefined) {
  const calls: Call[] = [];
  const f = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(String(input));
    calls.push({ url: url.toString(), init });
    const r = routes(url, init, calls) ?? { status: 404, body: { code: 404, message: "no route" } };
    return new Response(JSON.stringify(r.body), { status: r.status ?? 200, headers: { "content-type": "application/json" } });
  }) as typeof fetch;
  return { f, calls };
}

const tokens = (over: Partial<ZohoTokens> = {}): ZohoTokens => ({
  access_token: "AT1",
  refresh_token: "RT1",
  expires_at: Date.now() + 3600_000,
  accounts_server: "https://accounts.zoho.com",
  api_base: "https://www.zohoapis.com",
  organization_id: "10234695",
  ...over,
});

beforeEach(() => {
  process.env.ZOHO_CLIENT_ID = "1000.TEST";
  process.env.ZOHO_CLIENT_SECRET = "secret";
});
afterEach(() => {
  delete process.env.ZOHO_CLIENT_ID;
  delete process.env.ZOHO_CLIENT_SECRET;
});

describe("Zoho OAuth", () => {
  it("builds the consent URL with offline access and our scopes", () => {
    const u = new URL(authorizeUrl("https://app.example/cb", "STATE"));
    expect(u.origin + u.pathname).toBe("https://accounts.zoho.com/oauth/v2/auth");
    expect(Object.fromEntries(u.searchParams)).toMatchObject({ response_type: "code", client_id: "1000.TEST", access_type: "offline", prompt: "consent", state: "STATE", redirect_uri: "https://app.example/cb" });
    expect(u.searchParams.get("scope")).toContain("ZohoInventory.purchaseorders.CREATE");
  });

  it("exchanges the code at the accounts server Zoho named, and maps the API host", async () => {
    const { f, calls } = fakeZoho((url) =>
      url.pathname === "/oauth/v2/token" ? { body: { access_token: "AT", refresh_token: "RT", expires_in: 3600, api_domain: "https://api.zoho.eu" } } : undefined,
    );
    const t = await exchangeCode("CODE", "https://app.example/cb", "https://accounts.zoho.eu", f);
    expect(calls[0].url).toBe("https://accounts.zoho.eu/oauth/v2/token");
    expect(String(calls[0].init?.body)).toContain("grant_type=authorization_code");
    expect(t).toMatchObject({ access_token: "AT", refresh_token: "RT", accounts_server: "https://accounts.zoho.eu", api_base: "https://www.zohoapis.eu" });
  });

  it("refuses an accounts server that isn't Zoho's", () => {
    expect(() => accountsServer("https://evil.example")).toThrow(ZohoError);
    expect(accountsServer("https://accounts.zohocloud.ca")).toBe("https://accounts.zohocloud.ca");
    expect(apiBaseFor("https://accounts.zoho.in")).toBe("https://www.zohoapis.in");
  });

  it("fails clearly without a refresh token", async () => {
    const { f } = fakeZoho(() => ({ body: { access_token: "AT", expires_in: 3600 } }));
    await expect(exchangeCode("CODE", "https://x/cb", null, f)).rejects.toThrow(/no refresh token/);
  });
});

describe("Zoho API calls", () => {
  it("sends Zoho-oauthtoken + organization_id, and refreshes once on 401", async () => {
    let saved: ZohoTokens | null = null;
    const { f, calls } = fakeZoho((url, init) => {
      if (url.pathname === "/oauth/v2/token") return { body: { access_token: "AT2", expires_in: 3600 } };
      const auth = (init?.headers as Record<string, string>)?.authorization;
      if (auth === "Zoho-oauthtoken AT1") return { status: 401, body: { code: 57, message: "expired" } };
      return { body: { code: 0, items: [{ item_id: "1", name: "Cement", sku: "cem-1", available_stock: 40 }], page_context: { has_more_page: false } } };
    });
    const c = new ZohoClient(tokens(), async (t) => void (saved = t), f);
    const items = await c.items();
    expect(items).toHaveLength(1);
    const apiCalls = calls.filter((x) => x.url.includes("/inventory/v1/items"));
    expect(apiCalls).toHaveLength(2);
    expect(apiCalls[1].url).toContain("organization_id=10234695");
    expect(saved!.access_token).toBe("AT2");
  });

  it("pages through items and keeps only vendors from contacts", async () => {
    const { f } = fakeZoho((url) => {
      const page = Number(url.searchParams.get("page"));
      if (url.pathname.endsWith("/items")) return { body: { code: 0, items: [{ item_id: String(page), name: `I${page}` }], page_context: { has_more_page: page < 3 } } };
      if (url.pathname.endsWith("/contacts"))
        return {
          body: {
            code: 0,
            contacts: [
              { contact_id: "c1", contact_name: "Buyer Ltd", contact_type: "customer" },
              { contact_id: "v1", contact_name: "Suame Cement", contact_type: "vendor" },
            ],
            page_context: { has_more_page: false },
          },
        };
    });
    const c = new ZohoClient(tokens(), async () => {}, f);
    expect((await c.items()).map((i) => i.item_id)).toEqual(["1", "2", "3"]);
    expect((await c.vendors()).map((v) => v.contact_id)).toEqual(["v1"]);
  });

  it("creates a purchase order with vendor, reference and line items", async () => {
    const { f, calls } = fakeZoho((url, init) =>
      url.pathname.endsWith("/purchaseorders") && init?.method === "POST" ? { status: 201, body: { code: 0, purchaseorder: { purchaseorder_id: "9", purchaseorder_number: "PO-00009" } } } : undefined,
    );
    const c = new ZohoClient(tokens(), async () => {}, f);
    const po = await c.createPurchaseOrder({ vendorId: "v1", reference: "PO-0007", lines: [{ itemId: "1", quantity: 80, rate: 94 }] });
    expect(po.purchaseorder_number).toBe("PO-00009");
    expect(JSON.parse(String(calls[0].init?.body))).toMatchObject({ vendor_id: "v1", reference_number: "PO-0007", line_items: [{ item_id: "1", quantity: 80, rate: 94 }] });
  });

  it("turns Zoho error bodies into ZohoError", async () => {
    const { f } = fakeZoho(() => ({ status: 400, body: { code: 1002, message: "Item does not exist." } }));
    const c = new ZohoClient(tokens(), async () => {}, f);
    await expect(c.organizations()).rejects.toMatchObject({ code: 1002, message: "Item does not exist." });
  });
});

describe("stock field fallbacks", () => {
  it("reads whichever stock field the org returns", () => {
    expect(stockOf({ item_id: "1", name: "a", available_stock: 12 })).toBe(12);
    expect(stockOf({ item_id: "1", name: "a", stock_on_hand: "7" })).toBe(7);
    expect(stockOf({ item_id: "1", name: "a", locations: [{ location_available_stock: "3" }, { location_stock_on_hand: 4 }] })).toBe(7);
    expect(stockOf({ item_id: "1", name: "a" })).toBeNull();
  });
});

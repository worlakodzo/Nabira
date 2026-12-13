import { describe, expect, it } from "vitest";
import { buildReplenishmentRequest, needsReplenishment, replenishmentQuantity, stockStatus } from "./replenishment";
import { rankQuotes } from "./scoring";
import { shouldNegotiate, supplierCounterOffer } from "./negotiation";
import { approvalRoute } from "./policy";
import { assertTransition, canTransition, statusForState, TRANSITIONS } from "./stateMachine";
import { parseQuoteRules, isComplete } from "./quoteParser";
import { supplierReply } from "./suppliers";
import { SEED_OFFERS, SEED_SUPPLIERS, SEED_ITEMS } from "./seed";
import type { Item, ParsedQuote } from "./types";

const cement: Item = {
  id: "item-cem",
  sku: "CEM-001",
  name: "Cement",
  unit: "bags",
  availableQty: 40,
  reorderPoint: 40,
  targetLevel: 120,
  consumptionQty: 15,
  currency: "GHS",
};

describe("Inventory Agent rules", () => {
  it("does not request stock above the reorder point", () => {
    expect(needsReplenishment({ ...cement, availableQty: 41 })).toBe(false);
    expect(buildReplenishmentRequest({ ...cement, availableQty: 55 }, new Date())).toBeNull();
  });

  it("requests stock at and below the reorder point", () => {
    expect(needsReplenishment(cement)).toBe(true);
    expect(needsReplenishment({ ...cement, availableQty: 10 })).toBe(true);
  });

  it("calculates target minus available", () => {
    expect(replenishmentQuantity(cement)).toBe(80);
    expect(replenishmentQuantity({ ...cement, availableQty: 0 })).toBe(120);
    expect(replenishmentQuantity({ ...cement, availableQty: 130 })).toBe(0);
  });

  it("builds the structured handoff request", () => {
    const req = buildReplenishmentRequest(cement, new Date("2026-12-13T10:00:00Z"))!;
    expect(req).toMatchObject({
      sku: "CEM-001",
      current_quantity: 40,
      reorder_point: 40,
      target_quantity: 120,
      recommended_purchase_quantity: 80,
      source: "inventory_agent",
      status: "pending_procurement",
    });
  });

  it("reports stock status", () => {
    expect(stockStatus({ availableQty: 0, reorderPoint: 40 }, false)).toBe("out");
    expect(stockStatus({ availableQty: 30, reorderPoint: 40 }, true)).toBe("replenishing");
    expect(stockStatus({ availableQty: 30, reorderPoint: 40 }, false)).toBe("low");
    expect(stockStatus({ availableQty: 90, reorderPoint: 40 }, false)).toBe("healthy");
  });
});

const cementQuotes: ParsedQuote[] = [
  { supplierId: "A", unitPrice: 95, availableQty: 100, leadDays: 3, currency: "GHS" },
  { supplierId: "B", unitPrice: 90, availableQty: 120, leadDays: 5, currency: "GHS" },
  { supplierId: "C", unitPrice: 98, availableQty: 200, leadDays: 2, currency: "GHS" },
  { supplierId: "D", unitPrice: 88, availableQty: 50, leadDays: 6, currency: "GHS" },
];

describe("Procurement Agent scoring", () => {
  it("excludes suppliers that cannot fulfil the full quantity", () => {
    const rec = rankQuotes(cementQuotes, 80, "best_value");
    const d = rec.ranked.find((q) => q.supplierId === "D")!;
    expect(d.canFulfil).toBe(false);
    expect(d.rank).toBeNull();
    expect(rec.cheapest!.supplierId).toBe("B"); // D is cheaper but excluded
  });

  it("ranks best value deterministically (C: fast, plenty of stock)", () => {
    const rec = rankQuotes(cementQuotes, 80, "best_value");
    expect(rec.winner!.supplierId).toBe("C");
    expect(rec.ranked.map((q) => q.supplierId)).toEqual(["C", "A", "B", "D"]);
    expect(rec.winner!.score!.total).toBeCloseTo(0.959, 3);
    // same input, same output
    expect(rankQuotes(cementQuotes, 80, "best_value")).toEqual(rec);
  });

  it("honours the lowest price and fastest delivery strategies", () => {
    expect(rankQuotes(cementQuotes, 80, "lowest_price").winner!.supplierId).toBe("B");
    expect(rankQuotes(cementQuotes, 80, "fastest_delivery").winner!.supplierId).toBe("C");
  });

  it("returns no winner when nobody can fulfil", () => {
    const rec = rankQuotes(cementQuotes, 500, "best_value");
    expect(rec.winner).toBeNull();
    expect(rec.reasons[0]).toMatch(/No supplier/);
  });

  it("breaks score ties on total, then lead time, then id", () => {
    const tie: ParsedQuote[] = [
      { supplierId: "Y", unitPrice: 10, availableQty: 100, leadDays: 2, currency: "GHS" },
      { supplierId: "X", unitPrice: 10, availableQty: 100, leadDays: 2, currency: "GHS" },
    ];
    expect(rankQuotes(tie, 50, "best_value").winner!.supplierId).toBe("X");
  });
});

describe("Negotiation", () => {
  it("negotiates only when the winner is not the cheapest", () => {
    expect(shouldNegotiate(rankQuotes(cementQuotes, 80, "best_value"))).toBe(true);
    expect(shouldNegotiate(rankQuotes(cementQuotes, 80, "lowest_price"))).toBe(false);
  });

  it("meets halfway but never goes under the floor", () => {
    expect(supplierCounterOffer(98, 90, 93)).toBe(94);
    expect(supplierCounterOffer(98, 80, 93)).toBe(93);
    expect(supplierCounterOffer(98, 97, 99)).toBe(98); // floor above own price: no change
  });
});

describe("Approval policy", () => {
  const settings = { autoApproveLimit: 20000, currency: "GHS" };
  it("auto-approves within the limit for approved suppliers", () => {
    expect(approvalRoute(7520, "approved", settings).route).toBe("auto");
  });
  it("sends large purchases, held suppliers and limit 0 to a human", () => {
    expect(approvalRoute(25000, "approved", settings).route).toBe("human");
    expect(approvalRoute(100, "on_hold", settings).route).toBe("human");
    expect(approvalRoute(100, "approved", { autoApproveLimit: 0, currency: "GHS" }).route).toBe("human");
  });
});

describe("Workflow state machine", () => {
  it("allows the happy path", () => {
    const path = [
      "low_stock_detected",
      "replenishment_requested",
      "sourcing_suppliers",
      "rfqs_generated",
      "quotations_received",
      "evaluating_quotations",
      "negotiating",
      "awaiting_approval",
      "approved",
      "purchase_order_created",
      "awaiting_goods_receipt",
      "goods_received",
      "inventory_updated",
      "completed",
    ] as const;
    for (let i = 1; i < path.length; i++) expect(canTransition(path[i - 1], path[i])).toBe(true);
  });

  it("refuses to order without approval", () => {
    expect(canTransition("awaiting_approval", "purchase_order_created")).toBe(false);
    expect(canTransition("evaluating_quotations", "purchase_order_created")).toBe(false);
    expect(() => assertTransition("rejected", "purchase_order_created")).toThrow(/Illegal/);
  });

  it("terminal states have no exits and map to statuses", () => {
    for (const s of ["completed", "rejected", "failed", "cancelled"] as const) expect(TRANSITIONS[s]).toHaveLength(0);
    expect(statusForState("rejected")).toBe("rejected");
    expect(statusForState("negotiating")).toBe("active");
  });
});

describe("Quote parsing (rules fallback)", () => {
  // Every seeded supplier style must round-trip through the rules parser.
  for (const offer of SEED_OFFERS) {
    const supplier = SEED_SUPPLIERS.find((s) => s.code === offer.supplier)!;
    const item = SEED_ITEMS.find((i) => i.sku === offer.sku)!;
    it(`parses ${supplier.persona.tone} reply from ${supplier.name} for ${offer.sku}`, () => {
      const text = supplierReply({
        persona: supplier.persona,
        supplierName: supplier.name,
        itemName: item.name,
        unit: item.unit,
        requestedQty: 80,
        availableQty: offer.availableQty,
        unitPrice: offer.unitPrice,
        leadDays: offer.leadDays,
        rfqRef: "RFQ-0001-01",
      });
      const parsed = parseQuoteRules(text);
      expect(isComplete(parsed)).toBe(true);
      expect(parsed).toMatchObject({
        unitPrice: offer.unitPrice,
        availableQty: offer.availableQty,
        leadDays: offer.leadDays,
      });
    });
  }
});

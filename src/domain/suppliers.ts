// Simulated supplier behaviour. Replies are deterministic text built from the
// supplier's offer, written in the supplier's own style, so the Procurement Agent
// has a realistic, messy message to parse. All of it is clearly labelled simulated.

export type SupplierTone = "formal" | "whatsapp" | "brief";

export interface SupplierPersona {
  tone: SupplierTone;
  terms: string;
  signature: string;
}

export interface ReplyInput {
  persona: SupplierPersona;
  supplierName: string;
  itemName: string;
  unit: string;
  requestedQty: number;
  availableQty: number;
  unitPrice: number;
  leadDays: number;
  rfqRef: string;
}

export function rfqMessage(p: {
  supplierName: string;
  itemName: string;
  sku: string;
  qty: number;
  unit: string;
  rfqRef: string;
  buyer: string;
}): string {
  return [
    `Hello ${p.supplierName},`,
    `Request for quotation ${p.rfqRef} from ${p.buyer}.`,
    `Item: ${p.itemName} (${p.sku})`,
    `Quantity: ${fmtQty(p.qty)} ${p.unit}`,
    `Please reply with your unit price, quantity you can supply, delivery lead time and payment terms.`,
    `— Nabira Procurement Agent (simulated RFQ)`,
  ].join("\n");
}

export function supplierReply(r: ReplyInput): string {
  const price = r.unitPrice.toFixed(2);
  const canFulfil = r.availableQty >= r.requestedQty;
  switch (r.persona.tone) {
    case "formal":
      return [
        `Dear Procurement Team,`,
        `Thank you for RFQ ${r.rfqRef}. We currently hold ${fmtQty(r.availableQty)} ${r.unit} of ${r.itemName} in stock` +
          (canFulfil
            ? ` and are pleased to quote GHS ${price} per unit for your ${fmtQty(r.requestedQty)} ${r.unit}.`
            : `, so we can only partially fulfil your request, at GHS ${price} per unit.`),
        `Delivery: within ${r.leadDays} working days of a confirmed order.`,
        `Payment terms: ${r.persona.terms}.`,
        `Kind regards,`,
        r.persona.signature,
      ].join("\n");
    case "whatsapp":
      return (
        `Hi boss 👋 ${r.rfqRef} received. We fit supply ${fmtQty(r.availableQty)} ${r.unit} ` +
        `@ ${trimPrice(r.unitPrice)} cedis each. Delivery ${r.leadDays === 1 ? "1 day" : `${r.leadDays} days`}. ` +
        `${r.persona.terms}. ${r.persona.signature}`
      );
    default:
      return [
        `RE: ${r.rfqRef}`,
        `Avail qty: ${fmtQty(r.availableQty)}`,
        `Unit price: GH₵${price}`,
        `Lead time: ${r.leadDays}d`,
        `Terms: ${r.persona.terms}`,
        `- ${r.persona.signature}`,
      ].join("\n");
  }
}

export function counterOfferMessage(p: {
  supplierName: string;
  ownPrice: number;
  competingPrice: number;
  leadDays: number;
  qty: number;
  unit: string;
}): string {
  return (
    `Hello ${p.supplierName}, thank you for your quote of GHS ${p.ownPrice.toFixed(2)} per unit. ` +
    `We have a competing offer at GHS ${p.competingPrice.toFixed(2)}. Your ${p.leadDays}-day delivery is our preference — ` +
    `can you improve your price for ${fmtQty(p.qty)} ${p.unit}? (simulated negotiation)`
  );
}

export function counterOfferReply(p: {
  persona: SupplierPersona;
  ownPrice: number;
  newPrice: number;
  qty: number;
  unit: string;
}): string {
  if (p.newPrice >= p.ownPrice) {
    return p.persona.tone === "whatsapp"
      ? `Sorry boss, ${trimPrice(p.ownPrice)} cedis be our best price oo. ${p.persona.signature}`
      : `Unfortunately GHS ${p.ownPrice.toFixed(2)} per unit is already our best price. ${p.persona.signature}`;
  }
  return p.persona.tone === "whatsapp"
    ? `Ok boss, for ${fmtQty(p.qty)} ${p.unit} we go do ${trimPrice(p.newPrice)} cedis each. Final! ${p.persona.signature}`
    : `We can offer GHS ${p.newPrice.toFixed(2)} per unit for ${fmtQty(p.qty)} ${p.unit}. This is our final offer. ${p.persona.signature}`;
}

function fmtQty(n: number): string {
  return Number.isInteger(n) ? String(n) : n.toFixed(2);
}

function trimPrice(n: number): string {
  return Number.isInteger(n) ? String(n) : n.toFixed(2);
}

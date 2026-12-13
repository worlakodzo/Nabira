// Rule-based quote parser. It is the fallback when the AI parser is off,
// unavailable or returns something that fails validation.

export interface QuoteFields {
  unitPrice: number | null;
  availableQty: number | null;
  leadDays: number | null;
  terms: string | null;
}

const NUM = String.raw`(\d{1,3}(?:,\d{3})*(?:\.\d+)?|\d+(?:\.\d+)?)`;

export function parseQuoteRules(text: string): QuoteFields {
  const t = text.replace(/ /g, " ");
  return {
    unitPrice: firstNumber(t, [
      new RegExp(String.raw`(?:GHS|GH₵|GH¢|₵)\s*${NUM}\s*(?:per|\/|each)`, "i"),
      new RegExp(String.raw`unit price:?\s*(?:GHS|GH₵|GH¢|₵)?\s*${NUM}`, "i"),
      new RegExp(String.raw`@\s*${NUM}\s*(?:cedis|ghs)`, "i"),
      new RegExp(String.raw`${NUM}\s*cedis\s*(?:each|per)`, "i"),
      new RegExp(String.raw`(?:GHS|GH₵|GH¢|₵)\s*${NUM}`, "i"),
    ]),
    availableQty: firstNumber(t, [
      new RegExp(String.raw`avail(?:able)?\s*qty:?\s*${NUM}`, "i"),
      new RegExp(String.raw`hold\s+${NUM}`, "i"),
      new RegExp(String.raw`supply\s+${NUM}`, "i"),
      new RegExp(String.raw`${NUM}\s+(?:bags|lengths|sheets|pipes|buckets|boxes|units)\s+(?:in stock|available)`, "i"),
    ]),
    leadDays: firstNumber(t, [
      new RegExp(String.raw`within\s+${NUM}\s+(?:working\s+)?days?`, "i"),
      new RegExp(String.raw`lead time:?\s*${NUM}\s*d`, "i"),
      new RegExp(String.raw`delivery:?\s*${NUM}\s*days?`, "i"),
      new RegExp(String.raw`${NUM}\s*(?:working\s+)?days?`, "i"),
    ]),
    terms: firstText(t, [/payment terms:\s*([^\n.]+)/i, /terms:\s*([^\n]+)/i]),
  };
}

function firstNumber(text: string, patterns: RegExp[]): number | null {
  for (const p of patterns) {
    const m = text.match(p);
    if (m?.[1]) {
      const n = Number(m[1].replace(/,/g, ""));
      if (Number.isFinite(n)) return n;
    }
  }
  return null;
}

function firstText(text: string, patterns: RegExp[]): string | null {
  for (const p of patterns) {
    const m = text.match(p);
    if (m?.[1]) return m[1].trim();
  }
  return null;
}

export function isComplete(f: QuoteFields): f is { unitPrice: number; availableQty: number; leadDays: number; terms: string | null } {
  return f.unitPrice !== null && f.unitPrice > 0 && f.availableQty !== null && f.availableQty >= 0 && f.leadDays !== null && f.leadDays >= 0;
}

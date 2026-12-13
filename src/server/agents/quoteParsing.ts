import { isComplete, parseQuoteRules } from "@/domain/quoteParser";

export interface ParsedFields {
  unitPrice: number;
  availableQty: number;
  leadDays: number;
  terms: string | null;
}

export type QuoteParseResult =
  | { ok: true; fields: ParsedFields; parsedBy: "ai" | "rules" }
  | { ok: false; parsedBy: "ai" | "rules"; error: string };

/**
 * Reads a supplier's free-text reply into structured fields.
 * Order: AI (when enabled and it returns schema-valid output) → rules fallback.
 * The AI path is registered by src/server/agents/ai.ts so this module stays usable in tests.
 */
export type AiQuoteParser = (text: string, hint: { itemName: string; unit: string }) => Promise<ParsedFields | null>;

let aiParser: AiQuoteParser | null = null;
export function registerAiQuoteParser(fn: AiQuoteParser | null): void {
  aiParser = fn;
}

export async function parseSupplierQuote(text: string, hint: { itemName: string; unit: string }): Promise<QuoteParseResult> {
  if (aiParser) {
    try {
      const fields = await aiParser(text, hint);
      if (fields && fields.unitPrice > 0 && fields.availableQty >= 0 && fields.leadDays >= 0) {
        return { ok: true, fields, parsedBy: "ai" };
      }
    } catch (err) {
      console.warn("[quote-parse] AI parser failed, using rules:", (err as Error).message);
    }
  }
  const rules = parseQuoteRules(text);
  if (isComplete(rules)) return { ok: true, fields: rules, parsedBy: "rules" };
  return { ok: false, parsedBy: "rules", error: "Could not read price, quantity and lead time from the reply." };
}

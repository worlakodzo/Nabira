import { round2 } from "./replenishment";
import type { ParsedQuote, Recommendation, ScoredQuote, ScoringWeights, Strategy } from "./types";

export const DEFAULT_WEIGHTS: ScoringWeights = { price: 0.5, delivery: 0.3, availability: 0.2 };

/** The weights each strategy actually applies. best_value uses the world's configured weights. */
export function strategyWeights(strategy: Strategy, configured: ScoringWeights): ScoringWeights {
  switch (strategy) {
    case "lowest_price":
      return { price: 1, delivery: 0, availability: 0 };
    case "fastest_delivery":
      return { price: 0, delivery: 1, availability: 0 };
    default:
      return configured;
  }
}

/**
 * Deterministic ranking (docs/03-domain.md "Supplier scoring"):
 *  - only suppliers that can fulfil the whole quantity are ranked
 *  - price score        = cheapest total / this total
 *  - delivery score     = fastest lead / this lead   (a 0-day lead scores 1)
 *  - availability score = min(available / requested, 2) / 2   (headroom = reliability)
 *  - ties: lower total, then shorter lead, then supplier id
 */
export function rankQuotes(
  quotes: ParsedQuote[],
  requestedQty: number,
  strategy: Strategy,
  configured: ScoringWeights = DEFAULT_WEIGHTS,
): Recommendation {
  const weights = strategyWeights(strategy, configured);
  const all: ScoredQuote[] = quotes.map((q) => {
    const canFulfil = q.availableQty >= requestedQty;
    return {
      ...q,
      totalPrice: round2(q.unitPrice * requestedQty),
      canFulfil,
      score: null,
      rank: null,
      excludedReason: canFulfil
        ? undefined
        : `Can supply ${q.availableQty}, needs ${requestedQty}`,
    };
  });

  const eligible = all.filter((q) => q.canFulfil);
  if (eligible.length === 0) {
    return {
      strategy,
      weights,
      requestedQty,
      ranked: all,
      winner: null,
      cheapest: null,
      fastest: null,
      reasons: ["No supplier can fulfil the full quantity."],
    };
  }

  const minTotal = Math.min(...eligible.map((q) => q.totalPrice));
  const minLead = Math.min(...eligible.map((q) => q.leadDays));
  for (const q of eligible) {
    const price = minTotal / q.totalPrice;
    const delivery = q.leadDays === 0 ? 1 : minLead / q.leadDays;
    const availability = Math.min(q.availableQty / requestedQty, 2) / 2;
    const total = weights.price * price + weights.delivery * delivery + weights.availability * availability;
    q.score = { price: r3(price), delivery: r3(delivery), availability: r3(availability), total: r3(total) };
  }

  const sorted = [...eligible].sort(
    (a, b) =>
      b.score!.total - a.score!.total ||
      a.totalPrice - b.totalPrice ||
      a.leadDays - b.leadDays ||
      a.supplierId.localeCompare(b.supplierId),
  );
  sorted.forEach((q, i) => (q.rank = i + 1));

  const winner = sorted[0];
  const cheapest = [...eligible].sort((a, b) => a.totalPrice - b.totalPrice || a.leadDays - b.leadDays)[0];
  const fastest = [...eligible].sort((a, b) => a.leadDays - b.leadDays || a.totalPrice - b.totalPrice)[0];

  const ranked = [...sorted, ...all.filter((q) => !q.canFulfil)];
  return {
    strategy,
    weights,
    requestedQty,
    ranked,
    winner,
    cheapest,
    fastest,
    reasons: explainDeterministically(winner, cheapest, fastest, all.length - eligible.length),
  };
}

/** Plain-language reasons built from numbers only. The AI may rephrase these, never change them. */
function explainDeterministically(
  winner: ScoredQuote,
  cheapest: ScoredQuote,
  fastest: ScoredQuote,
  excluded: number,
): string[] {
  const reasons: string[] = [];
  reasons.push(`Highest overall score (${winner.score!.total.toFixed(3)}).`);
  if (winner.supplierId === cheapest.supplierId) reasons.push("Lowest total cost of all eligible quotes.");
  else
    reasons.push(
      `Costs ${round2(winner.totalPrice - cheapest.totalPrice)} more than the cheapest quote.`,
    );
  if (winner.supplierId === fastest.supplierId) reasons.push(`Fastest delivery (${winner.leadDays} days).`);
  else reasons.push(`Delivers in ${winner.leadDays} days vs fastest ${fastest.leadDays} days.`);
  if (excluded > 0) reasons.push(`${excluded} supplier(s) excluded: cannot fulfil the full quantity.`);
  return reasons;
}

function r3(n: number): number {
  return Math.round(n * 1000) / 1000;
}

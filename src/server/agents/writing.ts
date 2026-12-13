// Agent-written text: the negotiation message and the recommendation explanation.
// Numbers always come from the engine; the model only words them. If it fails, or
// drops a number it was given, we keep the deterministic template.

import { aiBudgetAllows, aiEnabled, aiModel, aiTimeoutMs, claude } from "./ai";

function textOf(res: { content: { type: string }[] }): string {
  return res.content
    .flatMap((b) => (b.type === "text" ? [(b as { type: "text"; text: string }).text] : []))
    .join("")
    .trim();
}

/** Every given figure must appear in the text, so the model can't misquote a price. */
function mentionsAll(text: string, figures: string[]): boolean {
  const flat = text.replace(/,/g, "");
  return figures.every((f) => flat.includes(f.replace(/,/g, "")));
}

export async function writeCounterOffer(input: {
  supplierName: string;
  itemName: string;
  qty: number;
  unit: string;
  ownPrice: number;
  competingPrice: number;
  leadDays: number;
  buyer: string;
  fallback: string;
  worldId?: string;
}): Promise<{ text: string; by: "ai" | "template" }> {
  if (!aiEnabled() || (input.worldId && !(await aiBudgetAllows(input.worldId)))) return { text: input.fallback, by: "template" };
  try {
    const res = await claude().messages.create(
      {
        model: aiModel(),
        max_tokens: 1500,
        output_config: { effort: "low" },
        system:
          "You are the Procurement Agent for a small building-materials shop in Ghana. Write short, polite, firm negotiation messages to suppliers. 2–3 sentences, no greeting line breaks, no sign-off, no invented facts.",
        messages: [
          {
            role: "user",
            content: [
              `Write one message to ${input.supplierName} asking them to improve their quote.`,
              `Item: ${input.qty} ${input.unit} of ${input.itemName}.`,
              `Their price: GHS ${input.ownPrice.toFixed(2)} per unit. A competing supplier offers GHS ${input.competingPrice.toFixed(2)} per unit.`,
              `We prefer them because they deliver in ${input.leadDays} days.`,
              `Mention both prices exactly as written above. Do not offer a price yourself. Buyer: ${input.buyer}.`,
            ].join("\n"),
          },
        ],
      },
      { timeout: aiTimeoutMs() },
    );
    const text = textOf(res);
    if (res.stop_reason !== "end_turn" || !text || !mentionsAll(text, [input.ownPrice.toFixed(2), input.competingPrice.toFixed(2)])) {
      return { text: input.fallback, by: "template" };
    }
    return { text: `${text} (simulated negotiation)`, by: "ai" };
  } catch (err) {
    console.warn("[writing] counter-offer fell back to template:", (err as Error).message);
    return { text: input.fallback, by: "template" };
  }
}

export interface ExplainInput {
  itemName: string;
  unit: string;
  qty: number;
  strategy: string;
  weights: { price: number; delivery: number; availability: number };
  winner: { name: string; unitPrice: number; total: number; leadDays: number; available: number; score: number };
  others: { name: string; unitPrice: number; total: number; leadDays: number; available: number; score: number | null; excluded?: string }[];
  savings: number;
  route: string | null;
  routeReason: string | null;
  /** Where the run is now, so the note doesn't promise what already happened. */
  stage: string;
}

/** A plain-language note from the Procurement Agent, grounded only in the ranking it is given. */
export async function explainRecommendation(input: ExplainInput): Promise<string | null> {
  if (!aiEnabled()) return null;
  const res = await claude().messages.create(
    {
      model: aiModel(),
      max_tokens: 3000,
      output_config: { effort: "low" },
      system: [
        "You are the Procurement Agent explaining a purchase recommendation to a busy shop owner.",
        "Use only the data given. Do not invent suppliers, prices or facts. Use GHS amounts as given.",
        "The ranking was calculated by a deterministic engine; explain it, don't change it.",
        "Write 3–4 short sentences of plain prose: why this supplier, the main trade-off against the alternatives, and where the purchase stands now (`stage`: say what happened if it is already decided, or what happens next if not). No headings, no bullet points.",
      ].join("\n"),
      messages: [{ role: "user", content: `Recommendation data (JSON):\n${JSON.stringify(input)}` }],
    },
    { timeout: Math.max(aiTimeoutMs(), 15000) },
  );
  if (res.stop_reason === "refusal") return null;
  return textOf(res) || null;
}

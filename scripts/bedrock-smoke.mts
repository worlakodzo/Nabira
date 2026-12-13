// Bedrock connectivity check: one small request that reads a supplier quote into JSON.
// Run: npm run ai:smoke   (reads .env.local; never prints the key)

import { AnthropicBedrockMantle } from "@anthropic-ai/bedrock-sdk";

const model = process.env.AI_MODEL_ID;
const region = process.env.BEDROCK_REGION;
if (!model || !region) {
  console.error("Set AI_MODEL_ID and BEDROCK_REGION in .env.local");
  process.exit(1);
}
const auth = process.env.AWS_BEARER_TOKEN_BEDROCK ? "Bedrock API key" : "AWS credential chain";
console.log(`model=${model} region=${region} auth=${auth}`);

const client = new AnthropicBedrockMantle({ awsRegion: region });
const quote =
  "Hi boss 👋 RFQ-0001-03 received. We fit supply 200 bags @ 98 cedis each. Delivery 2 days. 50% upfront, balance on delivery.";

const started = Date.now();
try {
  const res = await client.messages.create({
    model,
    max_tokens: 2000,
    output_config: { effort: "low" },
    messages: [
      {
        role: "user",
        content: `Extract unit_price (number, GHS), available_qty (number), lead_days (number) and terms (string) from this supplier reply. Reply with JSON only.\n\n${quote}`,
      },
    ],
  });
  if (res.stop_reason === "refusal") {
    console.error("Model refused:", res.stop_details);
    process.exit(2);
  }
  const text = res.content.flatMap((b) => (b.type === "text" ? [b.text] : [])).join("");
  console.log(`ok in ${Date.now() - started} ms · stop=${res.stop_reason} · tokens in/out=${res.usage.input_tokens}/${res.usage.output_tokens}`);
  console.log(text);
} catch (err) {
  const e = err as { status?: number; message?: string };
  console.error(`failed${e.status ? ` (HTTP ${e.status})` : ""}: ${e.message}`);
  process.exit(1);
}

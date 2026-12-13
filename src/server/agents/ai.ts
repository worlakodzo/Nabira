// The one place Nabira talks to Claude (Amazon Bedrock). Everything AI is optional:
// when AI is off or a call fails, callers fall back to deterministic behaviour.

import { AnthropicBedrock, AnthropicBedrockMantle } from "@anthropic-ai/bedrock-sdk";

type Client = AnthropicBedrockMantle | AnthropicBedrock;

let cached: Client | null = null;

export function aiEnabled(): boolean {
  return process.env.AI_ENABLED === "true" && !!aiModel();
}

/** BEDROCK_MODEL_ID when the Amplify integration pins a model, else AI_MODEL_ID. */
export function aiModel(): string {
  return process.env.BEDROCK_MODEL_ID ?? process.env.AI_MODEL_ID ?? "";
}

export function aiTimeoutMs(): number {
  return Number(process.env.AI_TIMEOUT_MS ?? 8000);
}

/**
 * Bedrock client. `mantle` (default) is Bedrock's Messages-API endpoint; `runtime` is the
 * classic InvokeModel path, kept for IAM setups that only grant bedrock:InvokeModel.
 * Credentials: AWS_BEARER_TOKEN_BEDROCK (local API key) or the AWS credential chain
 * (the Amplify Bedrock integration's role when deployed).
 */
export function claude(): Client {
  if (cached) return cached;
  const awsRegion = process.env.BEDROCK_REGION ?? process.env.AWS_REGION ?? "us-east-1";
  const opts = { awsRegion, maxRetries: 1, timeout: aiTimeoutMs() };
  cached = process.env.NABIRA_BEDROCK_API === "runtime" ? new AnthropicBedrock(opts) : new AnthropicBedrockMantle(opts);
  return cached;
}

/**
 * Per-world hourly AI budget for the engine's own calls (quote reading, negotiation wording).
 * Over budget, callers use their deterministic fallback, so a tab left open can't run up the bill.
 */
export async function aiBudgetAllows(worldId: string): Promise<boolean> {
  const { takeFromBudget } = await import("../rateLimit");
  const limit =
    worldId === "showcase" ? Number(process.env.NABIRA_AI_CALLS_PER_HOUR_SHOWCASE ?? 60) : Number(process.env.NABIRA_AI_CALLS_PER_HOUR_SANDBOX ?? 40);
  return takeFromBudget(`ai:${worldId}`, limit, 3600);
}

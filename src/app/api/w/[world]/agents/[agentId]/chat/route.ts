import type { NextRequest } from "next/server";
import { z } from "zod";
import { body, handle, HttpError, ok, resolveWorld } from "@/server/http";
import { getAgent } from "@/agents/definitions";
import { aiEnabled } from "@/server/agents/ai";
import { askAgent } from "@/server/agents/chat";
import { rateLimit } from "@/server/rateLimit";

const Chat = z
  .object({
    // the browser keeps the conversation; we only accept a short, well-formed tail of it
    messages: z
      .array(z.object({ role: z.enum(["user", "assistant"]), content: z.string().trim().min(1).max(2000) }))
      .min(1)
      .max(12)
      .refine((m) => m[m.length - 1].role === "user", "the last message must be from the user")
      .refine((m) => m[0].role === "user", "the conversation must start with the user"),
  })
  .strict();

/** "Try it": read-only Q&A with an agent over this world's live data. Allowed on the showcase too. */
export const POST = handle(async (req: NextRequest, ctx: RouteContext<"/api/w/[world]/agents/[agentId]/chat">) => {
  const { world, agentId } = await ctx.params;
  const worldId = await resolveWorld(req, world, "read");
  const agent = getAgent(agentId);
  if (!agent) throw new HttpError(404, "Agent not found", "not_found");
  if (agent.kind !== "ai") throw new HttpError(400, "The simulator is plain code; there's no one to chat with.", "invalid_request");
  if (!aiEnabled()) throw new HttpError(503, "AI is switched off on this deployment.", "ai_disabled");
  const input = await body(req, Chat);
  await rateLimit(req, "chat", Number(process.env.NABIRA_CHAT_PER_HOUR ?? 30));
  const started = Date.now();
  const { reply, toolCalls } = await askAgent(worldId, agent, input.messages);
  return ok({ reply, tools_used: toolCalls, ms: Date.now() - started });
});

import { handle, ok } from "@/server/http";
import { query } from "@/server/db";
import { aiEnabled } from "@/server/agents/ai";

export const GET = handle(async () => {
  const started = Date.now();
  await query("select 1");
  return ok({ ok: true, db_ms: Date.now() - started, version: process.env.NABIRA_VERSION ?? "dev", ai: aiEnabled() });
});

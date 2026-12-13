import type { NextRequest } from "next/server";
import { handle, ok, SANDBOX_COOKIE } from "@/server/http";
import { query } from "@/server/db";
import { createSandbox, isSandboxId } from "@/server/worlds";
import { rateLimit } from "@/server/rateLimit";

/** The caller's sandbox, if their cookie still points at a live one. */
export const GET = handle(async (req: NextRequest) => {
  const id = req.cookies.get(SANDBOX_COOKIE)?.value;
  if (!id || !isSandboxId(id)) return ok({ world_id: null });
  const rows = await query(`select id, expires_at from public.worlds where id = $1 and expires_at > now()`, [id]);
  return ok({ world_id: rows[0]?.id ?? null, expires_at: rows[0]?.expires_at ?? null });
});

/** Creates a fresh sandbox (seeded copy of the demo shop) and binds it to this browser. */
export const POST = handle(async (req: NextRequest) => {
  await rateLimit(req, "sandbox", Number(process.env.NABIRA_SANDBOXES_PER_HOUR ?? 10));
  const id = await createSandbox();
  const res = ok({ world_id: id }, { status: 201 });
  res.cookies.set(SANDBOX_COOKIE, id, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: Number(process.env.NABIRA_SANDBOX_TTL_HOURS ?? 24) * 3600,
  });
  return res;
});

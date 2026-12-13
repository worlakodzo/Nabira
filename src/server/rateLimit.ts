import { createHash } from "node:crypto";
import type { NextRequest } from "next/server";
import { query } from "./db";
import { HttpError } from "./http";

/** A salted hash of the caller's IP: rate limits never store a raw IP. */
export function callerKey(req: NextRequest): string {
  const ip = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || req.headers.get("x-real-ip") || "local";
  return createHash("sha256")
    .update(`${process.env.NABIRA_IP_SALT ?? "nabira-dev-salt"}:${ip}`)
    .digest("base64url")
    .slice(0, 22);
}

/** Takes one unit from a fixed-window bucket; false once `limit` is used up. */
export async function takeFromBudget(bucket: string, limit: number, windowSeconds = 3600): Promise<boolean> {
  const [row] = await query<{ count: number }>(
    `insert into public.rate_limits (bucket, count, expires_at)
     values ($1, 1, now() + make_interval(secs => $2))
     on conflict (bucket) do update set
       count = case when public.rate_limits.expires_at < now() then 1 else public.rate_limits.count + 1 end,
       expires_at = case when public.rate_limits.expires_at < now() then excluded.expires_at else public.rate_limits.expires_at end
     returning count`,
    [bucket, windowSeconds],
  );
  return row.count <= limit;
}

/**
 * Fixed-window counter in Postgres. Throws 429 once `limit` calls are used in the window.
 * Expired buckets are reused in place, so the table stays small.
 */
export async function rateLimit(req: NextRequest, name: string, limit: number, windowSeconds = 3600): Promise<void> {
  const bucket = `${name}:${callerKey(req)}`;
  const [row] = await query<{ count: number; expires_at: string }>(
    `insert into public.rate_limits (bucket, count, expires_at)
     values ($1, 1, now() + make_interval(secs => $2))
     on conflict (bucket) do update set
       count = case when public.rate_limits.expires_at < now() then 1 else public.rate_limits.count + 1 end,
       expires_at = case when public.rate_limits.expires_at < now() then excluded.expires_at else public.rate_limits.expires_at end
     returning count, expires_at`,
    [bucket, windowSeconds],
  );
  if (row.count > limit) {
    const mins = Math.max(1, Math.ceil((new Date(row.expires_at).getTime() - Date.now()) / 60000));
    throw new HttpError(429, `That's the limit for now. Try again in about ${mins} minute${mins === 1 ? "" : "s"}.`, "rate_limited");
  }
}

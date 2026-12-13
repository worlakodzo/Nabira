import { NextResponse, type NextRequest } from "next/server";
import { ZodError, type ZodType } from "zod";
import { ConflictError, NotFoundError } from "./engine/engine";
import { ZohoError } from "./connectors/zoho/client";
import { ensureShowcase, isSandboxId, SHOWCASE_ID } from "./worlds";
import { query } from "./db";

export const SANDBOX_COOKIE = "nabira_sandbox";

export class HttpError extends Error {
  constructor(
    readonly status: number,
    message: string,
    readonly code = "error",
  ) {
    super(message);
  }
}

/** Wraps a route handler: typed errors → JSON { error: { code, message } }. */
export function handle<A extends unknown[]>(fn: (...args: A) => Promise<Response>) {
  return async (...args: A): Promise<Response> => {
    try {
      return await fn(...args);
    } catch (err) {
      if (err instanceof HttpError) return fail(err.status, err.code, err.message);
      if (err instanceof ZodError) return fail(400, "invalid_request", err.issues.map((i) => `${i.path.join(".") || "body"}: ${i.message}`).join("; "));
      if (err instanceof NotFoundError) return fail(404, "not_found", err.message);
      if (err instanceof ConflictError) return fail(409, "conflict", err.message);
      if (err instanceof ZohoError) return fail(err.status >= 400 && err.status < 600 ? err.status : 502, `zoho_${err.code}`, err.message);
      console.error("[api] unhandled", err);
      return fail(500, "internal", "Something went wrong. The error was logged.");
    }
  };
}

export function ok(data: unknown, init?: ResponseInit): NextResponse {
  return NextResponse.json(data, init);
}

export function fail(status: number, code: string, message: string): NextResponse {
  return NextResponse.json({ error: { code, message } }, { status });
}

export async function body<T>(req: NextRequest, schema: ZodType<T>): Promise<T> {
  let raw: unknown = {};
  const text = await req.text();
  if (text) {
    try {
      raw = JSON.parse(text);
    } catch {
      throw new HttpError(400, "Body must be JSON", "invalid_json");
    }
  }
  return schema.parse(raw);
}

export type Access = "read" | "write";

/**
 * World access rules (docs/05-api.md "Access"):
 *  - showcase: anyone reads; nobody writes through the public API (the policy runs it)
 *  - sandbox:  only the browser holding its cookie reads or writes
 */
export async function resolveWorld(req: NextRequest, worldId: string, access: Access): Promise<string> {
  if (worldId === SHOWCASE_ID) {
    if (access === "write") throw new HttpError(403, "The showcase world runs on its own. Open your sandbox to take actions.", "showcase_read_only");
    await ensureShowcase();
    return worldId;
  }
  if (!isSandboxId(worldId)) throw new HttpError(404, "World not found", "not_found");
  if (req.cookies.get(SANDBOX_COOKIE)?.value !== worldId) throw new HttpError(403, "This sandbox belongs to another browser", "forbidden");
  const rows = await query(`select id from public.worlds where id = $1 and (expires_at is null or expires_at > now())`, [worldId]);
  if (!rows.length) throw new HttpError(404, "Sandbox expired. Start a new one.", "sandbox_expired");
  return worldId;
}

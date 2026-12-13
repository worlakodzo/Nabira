import type { NextRequest } from "next/server";
import { handle, HttpError, ok, resolveWorld } from "@/server/http";
import { worldSummary } from "@/server/queries";
import { disconnectCsv, importCsv } from "@/server/connectors/csv";
import { CSV_MAX_BYTES, validateCsv } from "@/domain/csv";
import { rateLimit } from "@/server/rateLimit";

type Ctx = RouteContext<"/api/w/[world]/integrations/csv">;

/**
 * Import items from a CSV into this sandbox. Accepts multipart/form-data (`file`, `activate`)
 * or JSON `{ csv, filename?, activate? }`. Invalid rows are reported by line; valid rows import.
 */
export const POST = handle(async (req: NextRequest, ctx: Ctx) => {
  const worldId = await resolveWorld(req, (await ctx.params).world, "write");
  await rateLimit(req, "csv", 30);
  let text: string;
  let filename = "items.csv";
  let activate = true;
  const type = req.headers.get("content-type") ?? "";
  if (type.includes("multipart/form-data")) {
    const form = await req.formData();
    const file = form.get("file");
    if (!(file instanceof File)) throw new HttpError(400, "Attach the CSV as `file`.", "invalid_request");
    if (file.size > CSV_MAX_BYTES) throw new HttpError(413, "File is larger than 1 MB.", "too_large");
    text = await file.text();
    filename = file.name || filename;
    activate = form.get("activate") !== "false";
  } else {
    const body = (await req.json().catch(() => null)) as { csv?: unknown; filename?: unknown; activate?: unknown } | null;
    if (!body || typeof body.csv !== "string") throw new HttpError(400, "Send { csv: string }.", "invalid_request");
    text = body.csv;
    if (typeof body.filename === "string" && body.filename.trim()) filename = body.filename.trim().slice(0, 120);
    if (body.activate === false) activate = false;
  }

  const result = validateCsv(text);
  if (result.items.length === 0) {
    return ok({ error: { code: "invalid_csv", message: "No valid rows to import." }, errors: result.errors, warnings: result.warnings }, { status: 422 });
  }
  const imported = await importCsv(worldId, result.items, { filename, activate, warnings: result.warnings });
  return ok({ ...imported, errors: result.errors, rows: result.items.length });
});

/** Stop using the CSV: archive its items and return to the internal inventory. */
export const DELETE = handle(async (req: NextRequest, ctx: Ctx) => {
  const worldId = await resolveWorld(req, (await ctx.params).world, "write");
  const summary = await worldSummary(worldId);
  await disconnectCsv(worldId, summary!.settings);
  return ok({ disconnected: true });
});

// CSV item import: parsing and validation (pure). docs/08-integrations.md "CSV connector".

export const CSV_MAX_ROWS = 500;
export const CSV_MAX_BYTES = 1_000_000;

export const CSV_TEMPLATE = [
  "sku,name,unit,quantity,reorder_point,target_level,unit_cost,category,consumption_qty",
  "TILE-30,Floor tile 30x30,boxes,60,20,80,55,Tiles,6",
  "SAND-T,Sharp sand,tonnes,12,4,20,350,Aggregates,2",
  "GLUE-5,Tile adhesive 20kg,bags,30,10,40,95,Tiles,4",
].join("\n");

export interface CsvItem {
  line: number;
  sku: string;
  name: string;
  unit: string;
  category: string | null;
  quantity: number;
  reorderPoint: number;
  targetLevel: number;
  unitCost: number | null;
  consumptionQty: number;
  raw: Record<string, string>;
}

export interface CsvIssue {
  line: number;
  message: string;
}

export interface CsvResult {
  items: CsvItem[];
  errors: CsvIssue[];
  warnings: CsvIssue[];
}

/** RFC 4180-ish: quoted fields, "" escapes, CRLF, BOM; comma or semicolon (detected from the header). */
export function parseCsv(text: string): { header: string[]; rows: { line: number; cells: string[] }[] } {
  const src = text.replace(/^﻿/, "");
  const firstLine = src.split(/\r?\n/, 1)[0] ?? "";
  const delim = (firstLine.match(/;/g)?.length ?? 0) > (firstLine.match(/,/g)?.length ?? 0) ? ";" : ",";
  const records: { line: number; cells: string[] }[] = [];
  let cells: string[] = [];
  let cell = "";
  let quoted = false;
  let line = 1;
  let recordLine = 1;
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (quoted) {
      if (ch === '"' && src[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (ch === '"') quoted = false;
      else {
        if (ch === "\n") line++;
        cell += ch;
      }
      continue;
    }
    if (ch === '"' && cell.trim() === "") {
      quoted = true;
      cell = "";
    } else if (ch === delim) {
      cells.push(cell);
      cell = "";
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && src[i + 1] === "\n") i++;
      cells.push(cell);
      if (cells.some((c) => c.trim() !== "")) records.push({ line: recordLine, cells });
      cells = [];
      cell = "";
      line++;
      recordLine = line;
    } else cell += ch;
  }
  cells.push(cell);
  if (cells.some((c) => c.trim() !== "")) records.push({ line: recordLine, cells });
  const [head, ...rows] = records;
  return { header: (head?.cells ?? []).map((h) => normaliseHeader(h)), rows };
}

const ALIASES: Record<string, string> = {
  code: "sku",
  item_code: "sku",
  item: "name",
  item_name: "name",
  description: "name",
  uom: "unit",
  qty: "quantity",
  stock: "quantity",
  on_hand: "quantity",
  stock_on_hand: "quantity",
  reorder: "reorder_point",
  reorder_level: "reorder_point",
  min: "reorder_point",
  target: "target_level",
  max: "target_level",
  max_stock: "target_level",
  cost: "unit_cost",
  price: "unit_cost",
  purchase_price: "unit_cost",
  sold_per_sale: "consumption_qty",
};

function normaliseHeader(h: string): string {
  const k = h.trim().toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "");
  return ALIASES[k] ?? k;
}

function num(v: string | undefined): number | null {
  if (v === undefined || v.trim() === "") return null;
  const n = Number(v.replace(/[, ]/g, "").replace(/^(GHS|GH₵|₵)/i, ""));
  return Number.isFinite(n) ? n : NaN;
}

export function validateCsv(text: string): CsvResult {
  const errors: CsvIssue[] = [];
  const warnings: CsvIssue[] = [];
  const items: CsvItem[] = [];
  if (new TextEncoder().encode(text).length > CSV_MAX_BYTES) return { items, errors: [{ line: 0, message: "File is larger than 1 MB." }], warnings };

  const { header, rows } = parseCsv(text);
  for (const required of ["sku", "name", "quantity"]) {
    if (!header.includes(required)) errors.push({ line: 1, message: `Missing a "${required}" column.` });
  }
  if (errors.length) return { items, errors, warnings };
  if (rows.length === 0) return { items, errors: [{ line: 2, message: "No item rows under the header." }], warnings };
  if (rows.length > CSV_MAX_ROWS) return { items, errors: [{ line: 0, message: `Too many rows (${rows.length}); the limit is ${CSV_MAX_ROWS}.` }], warnings };

  const seen = new Set<string>();
  for (const { line, cells } of rows) {
    const raw: Record<string, string> = {};
    header.forEach((h, i) => (raw[h] = (cells[i] ?? "").trim()));
    const sku = raw.sku.toUpperCase();
    const fail = (m: string) => errors.push({ line, message: m });

    if (!sku) {
      fail("SKU is empty.");
      continue;
    }
    if (!/^[A-Z0-9._-]{1,40}$/.test(sku)) {
      fail(`SKU "${raw.sku}" may only use letters, digits, . _ - (max 40).`);
      continue;
    }
    if (seen.has(sku)) {
      fail(`SKU ${sku} appears more than once.`);
      continue;
    }
    if (!raw.name) {
      fail(`${sku}: name is empty.`);
      continue;
    }
    const quantity = num(raw.quantity);
    if (quantity === null || Number.isNaN(quantity) || quantity < 0) {
      fail(`${sku}: quantity must be a number ≥ 0.`);
      continue;
    }
    const reorderIn = num(raw.reorder_point);
    const targetIn = num(raw.target_level);
    const costIn = num(raw.unit_cost);
    const consIn = num(raw.consumption_qty);
    if ([reorderIn, targetIn, costIn, consIn].some((v) => Number.isNaN(v))) {
      fail(`${sku}: reorder_point, target_level, unit_cost and consumption_qty must be numbers.`);
      continue;
    }
    const reorderPoint = reorderIn ?? Math.round(quantity * 0.4);
    const targetLevel = targetIn ?? Math.max(Math.round(quantity * 1.2), reorderPoint + 1);
    if (targetLevel <= reorderPoint) {
      fail(`${sku}: target_level (${targetLevel}) must be above reorder_point (${reorderPoint}).`);
      continue;
    }
    if (reorderIn === null || targetIn === null) warnings.push({ line, message: `${sku}: no reorder point/target given; using ${reorderPoint}/${targetLevel}.` });
    if (costIn === null) warnings.push({ line, message: `${sku}: no unit_cost, so suppliers can only quote it if they already sell this SKU.` });
    seen.add(sku);
    items.push({
      line,
      sku,
      name: raw.name.slice(0, 120),
      unit: (raw.unit || "units").slice(0, 20),
      category: raw.category ? raw.category.slice(0, 40) : null,
      quantity,
      reorderPoint,
      targetLevel,
      unitCost: costIn !== null && costIn > 0 ? costIn : null,
      consumptionQty: consIn ?? Math.max(1, Math.round(targetLevel * 0.1)),
      raw,
    });
  }
  return { items, errors, warnings };
}

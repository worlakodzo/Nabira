import { describe, expect, it } from "vitest";
import { CSV_TEMPLATE, parseCsv, validateCsv } from "./csv";

describe("CSV parsing", () => {
  it("reads the template", () => {
    const r = validateCsv(CSV_TEMPLATE);
    expect(r.errors).toEqual([]);
    expect(r.items.map((i) => i.sku)).toEqual(["TILE-30", "SAND-T", "GLUE-5"]);
    expect(r.items[0]).toMatchObject({ name: "Floor tile 30x30", unit: "boxes", quantity: 60, reorderPoint: 20, targetLevel: 80, unitCost: 55, consumptionQty: 6, line: 2 });
  });

  it("handles quotes, embedded commas, CRLF, BOM and semicolons", () => {
    const text = '﻿sku;name;qty\r\nA-1;"Nails, 3"" galvanised";10\r\n';
    const p = parseCsv(text);
    expect(p.header).toEqual(["sku", "name", "quantity"]);
    expect(p.rows[0].cells).toEqual(["A-1", 'Nails, 3" galvanised', "10"]);
  });

  it("maps header aliases and fills defaults with warnings", () => {
    const r = validateCsv("Item Code,Item Name,Stock\nx-1,Thing,50\n");
    expect(r.errors).toEqual([]);
    expect(r.items[0]).toMatchObject({ sku: "X-1", reorderPoint: 20, targetLevel: 60, unitCost: null });
    expect(r.warnings.map((w) => w.message).join(" ")).toMatch(/using 20\/60.*no unit_cost/);
  });

  it("reports bad rows by line and keeps the good ones", () => {
    const r = validateCsv(["sku,name,quantity,reorder_point,target_level", "OK-1,Good,10,2,20", "BAD 1,Bad,1,1,5", "OK-2,,5,1,5", "OK-3,Neg,-4,1,5", "OK-4,Inv,5,9,5", "OK-1,Dup,1,1,5"].join("\n"));
    expect(r.items.map((i) => i.sku)).toEqual(["OK-1"]);
    expect(r.errors.map((e) => e.line)).toEqual([3, 4, 5, 6, 7]);
  });

  it("refuses files without the required columns", () => {
    expect(validateCsv("name,qty\nA,1").errors[0].message).toMatch(/sku/);
  });
});

// Integration tests: the real engine against the local Amplify Postgres (Docker).
// Run with: npm run test:integration   (needs `aws amplifygen3 local run` up)

import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { closePool, query } from "../db";
import { createSandbox } from "../worlds";
import { confirmReceipt, ConflictError, decideApproval, tick } from "./engine";
import { adjustStock, createItem } from "../inventory";

process.env.NABIRA_LOCAL_BACKEND_URL ??= "http://localhost:3001";

const FAST = { stepDelayMs: 0, autoApproveDelaySeconds: 0, simDaySeconds: 0 };
const created: string[] = [];

async function newWorld(settings: Record<string, unknown> = {}): Promise<string> {
  const id = await createSandbox();
  created.push(id);
  await query(`update public.worlds set settings = settings || $2::jsonb where id = $1`, [id, JSON.stringify({ ...FAST, ...settings })]);
  return id;
}

async function cement(worldId: string) {
  return (await query(`select * from public.items where world_id = $1 and sku = 'CEM-001'`, [worldId]))[0];
}

async function activeRun(worldId: string) {
  return (await query(`select * from public.runs where world_id = $1 order by run_number desc limit 1`, [worldId]))[0];
}

/** Ticks without consumption until the run reaches `state` (or gives up). */
async function stepUntil(worldId: string, state: string, max = 30) {
  for (let i = 0; i < max; i++) {
    const run = await activeRun(worldId);
    if (run?.state === state) return run;
    await tick(worldId, { force: true, skipConsumption: true });
  }
  throw new Error(`run never reached ${state}; at ${(await activeRun(worldId))?.state}`);
}

async function eventKinds(worldId: string): Promise<string[]> {
  return (await query<{ kind: string }>(`select kind from public.events where world_id = $1 order by id`, [worldId])).map((e) => e.kind);
}

beforeAll(async () => {
  await query("select 1");
});

afterAll(async () => {
  if (created.length) await query(`delete from public.worlds where id = any($1)`, [created]);
  await closePool();
});

describe("cement replenishment cycle (docs/06-scenarios.md S1)", () => {
  let world: string;

  it("consumes 15 bags per event and detects the reorder point at 40", async () => {
    world = await newWorld();
    const item = await cement(world);
    const expected = [85, 70, 55, 40];
    for (let k = 0; k < 4; k++) {
      await tick(world, { consumeItemId: item.id });
      expect(Number((await cement(world)).available_qty)).toBe(expected[k]);
      const runs = await query(`select * from public.runs where world_id = $1`, [world]);
      expect(runs.length).toBe(k === 3 ? 1 : 0);
    }
    const run = await activeRun(world);
    expect(run.state).toBe("low_stock_detected");
    expect(run.request.recommended_purchase_quantity).toBe(80);
  });

  it("does not open a duplicate run while one is active", async () => {
    const item = await cement(world);
    await tick(world, { consumeItemId: item.id, consumeQty: 5 });
    const runs = await query(`select * from public.runs where world_id = $1`, [world]);
    expect(runs.length).toBe(1);
    // put the 5 bags back so the expected final stock stays 40 + 80
    await query(`update public.items set available_qty = 40 where id = $1`, [item.id]);
  });

  it("hands off, sources 4 suppliers, sends RFQs and reads every quote", async () => {
    await stepUntil(world, "evaluating_quotations");
    const run = await activeRun(world);
    const rfqs = await query(`select * from public.rfqs where run_id = $1`, [run.id]);
    expect(rfqs.length).toBe(4);
    const quotes = await query(`select * from public.quotes where run_id = $1 and round = 1`, [run.id]);
    expect(quotes.length).toBe(4);
    expect(quotes.every((q) => q.parse_ok)).toBe(true);
  });

  it("ranks Suame first, negotiates 98 → 94 and asks a human (sandbox limit 0)", async () => {
    const run = await stepUntil(world, "awaiting_approval");
    const suame = (await query(`select id from public.suppliers where world_id = $1 and code = 'suame-cement'`, [world]))[0];
    expect(run.recommended_supplier_id).toBe(suame.id);
    expect(run.recommendation.winner.unitPrice).toBe(94);
    expect(run.recommendation.winner.totalPrice).toBe(7520);
    expect(run.recommendation.savings).toBe(320);
    expect(run.recommendation.route).toBe("human");
    // a human-routed run never moves on its own
    await tick(world, { force: true, skipConsumption: true });
    expect((await activeRun(world)).state).toBe("awaiting_approval");
    const pos = await query(`select * from public.purchase_orders where run_id = $1`, [run.id]);
    expect(pos.length).toBe(0);
  });

  it("creates exactly one PO after approval, and refuses a second decision", async () => {
    const run = await activeRun(world);
    await decideApproval(world, run.id, { decision: "approved", decidedBy: "visitor" });
    await expect(decideApproval(world, run.id, { decision: "approved", decidedBy: "visitor" })).rejects.toBeInstanceOf(ConflictError);
    await stepUntil(world, "awaiting_goods_receipt");
    const pos = await query(`select * from public.purchase_orders where run_id = $1`, [run.id]);
    expect(pos.length).toBe(1);
    expect(pos[0]).toMatchObject({ po_number: "PO-0001", quantity: 80, unit_price: 94, total_amount: 7520, status: "issued" });
  });

  it("waits for goods receipt, then restocks to 120 and completes", async () => {
    const run = await activeRun(world);
    await tick(world, { force: true, skipConsumption: true });
    expect((await activeRun(world)).state).toBe("awaiting_goods_receipt"); // autoReceive is off in sandboxes
    expect(Number((await cement(world)).available_qty)).toBe(40);
    await confirmReceipt(world, run.id, null, "visitor");
    const done = await stepUntil(world, "completed");
    expect(done.status).toBe("completed");
    expect(Number((await cement(world)).available_qty)).toBe(120);
  });

  it("recorded the whole story as events", async () => {
    const kinds = await eventKinds(world);
    for (const k of [
      "consumption",
      "low_stock_detected",
      "handoff",
      "suppliers_found",
      "rfq_sent",
      "quote_received",
      "quote_parsed",
      "quotes_compared",
      "negotiation_sent",
      "negotiation_reply",
      "approval_requested",
      "approved",
      "po_created",
      "po_sent",
      "goods_received",
      "stock_updated",
      "run_completed",
    ]) {
      expect(kinds, `missing ${k}`).toContain(k);
    }
    const stats = (await query(`select stats from public.worlds where id = $1`, [world]))[0].stats;
    expect(stats).toMatchObject({ runs_started: 1, runs_completed: 1, pos_created: 1, spend: 7520, savings: 320 });
  });
});

describe("other paths", () => {
  it("a rejected purchase never creates a PO", async () => {
    const world = await newWorld();
    await query(`update public.items set available_qty = 40 where world_id = $1 and sku = 'CEM-001'`, [world]);
    const run = await stepUntil(world, "awaiting_approval");
    await decideApproval(world, run.id, { decision: "rejected", decidedBy: "visitor", reason: "Too expensive" });
    await tick(world, { force: true, skipConsumption: true });
    const after = (await query(`select * from public.runs where id = $1`, [run.id]))[0];
    expect(after.status).toBe("rejected");
    expect((await query(`select * from public.purchase_orders where run_id = $1`, [run.id])).length).toBe(0);
    // cement is still at 40, but the cooldown stops an immediate new run
    expect((await query(`select * from public.runs where world_id = $1`, [world])).length).toBe(1);
    // once the cooldown is over, the Inventory Agent raises it again
    await query(`update public.worlds set settings = settings || '{"reraiseCooldownSeconds":0}'::jsonb where id = $1`, [world]);
    await tick(world, { force: true, skipConsumption: true });
    expect((await query(`select * from public.runs where world_id = $1 and status = 'active'`, [world])).length).toBe(1);
  });

  it("changes requested re-ranks with the new strategy", async () => {
    const world = await newWorld();
    await query(`update public.items set available_qty = 40 where world_id = $1 and sku = 'CEM-001'`, [world]);
    const run = await stepUntil(world, "awaiting_approval");
    await decideApproval(world, run.id, { decision: "changes_requested", decidedBy: "visitor", strategy: "lowest_price" });
    const again = await stepUntil(world, "awaiting_approval");
    const tema = (await query(`select id from public.suppliers where world_id = $1 and code = 'tema-wholesale'`, [world]))[0];
    expect(again.recommended_supplier_id).toBe(tema.id);
  });

  it("the policy auto-approves and auto-receives in showcase-style settings", async () => {
    const world = await newWorld({ approvalMode: "threshold", autoApproveLimit: 20000, autoReceive: true });
    await query(`update public.items set available_qty = 40 where world_id = $1 and sku = 'CEM-001'`, [world]);
    const done = await stepUntil(world, "completed", 40);
    expect(done.status).toBe("completed");
    const approvals = await query(`select * from public.approvals where run_id = $1`, [done.id]);
    expect(approvals[0].decided_by).toBe("policy:auto");
  });

  it("concurrent ticks within the interval produce one tick", async () => {
    const world = await newWorld();
    await query(`update public.worlds set tick_interval_ms = 60000, last_tick_at = null where id = $1`, [world]);
    const results = await Promise.all(Array.from({ length: 5 }, () => tick(world)));
    expect(results.filter((r) => r.ticked).length).toBe(1);
  });

  it("an item added to the internal inventory gets suppliers and restocks", async () => {
    const world = await newWorld({ approvalMode: "autonomous", autonomousMaxPurchase: 0, autoReceive: true });
    const id = await createItem(world, { sku: "tile-30", name: "Floor tile 30x30", unit: "boxes", quantity: 20, reorder_point: 8, target_level: 40, unit_cost: 55 }, "Test");
    const offers = await query(`select * from public.supplier_offers where world_id = $1 and sku = 'TILE-30'`, [world]);
    expect(offers.length).toBe(3);
    await expect(adjustStock(world, id, { delta: -50, reason: "damaged" }, "Test")).rejects.toBeInstanceOf(ConflictError);
    await adjustStock(world, id, { delta: -15, reason: "damaged" }, "Test"); // 20 → 5, below reorder 8
    const done = await stepUntil(world, "completed", 40);
    expect(done.request.recommended_purchase_quantity).toBe(35);
    const item = (await query(`select available_qty from public.items where id = $1`, [id]))[0];
    expect(Number(item.available_qty)).toBe(40);
    expect((await query(`select decided_by from public.approvals where run_id = $1`, [done.id]))[0].decided_by).toBe("policy:auto");
  });

  it("the daily spend cap sends an autonomous purchase to a person", async () => {
    const world = await newWorld({ approvalMode: "autonomous", autonomousMaxPurchase: 0, dailySpendCap: 5000 });
    await query(`update public.items set available_qty = 40 where world_id = $1 and sku = 'CEM-001'`, [world]);
    const run = await stepUntil(world, "awaiting_approval");
    expect(run.recommendation.route).toBe("human");
    expect(run.recommendation.routeReason).toMatch(/daily cap/);
  });

  it("a deliberate sale during a background tick waits instead of being dropped", async () => {
    const world = await newWorld();
    const item = await cement(world);
    await query(`update public.worlds set tick_interval_ms = 1000, last_tick_at = null where id = $1`, [world]);
    // a background tick and four quick sales, all at once
    await Promise.all([tick(world), ...Array.from({ length: 4 }, () => tick(world, { consumeItemId: item.id }))]);
    expect(Number((await cement(world)).available_qty)).toBe(40); // 100 − 4 × 15
  });
});

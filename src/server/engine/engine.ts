// The deterministic workflow engine. One tick = (1) simulated consumption,
// (2) Inventory Agent evaluation, (3) advance every due replenishment run by one
// step. Steps are spaced by settings.stepDelayMs so each one is visible live.
// See docs/03-domain.md for the full contract.

import type { Db } from "../db";
import { withTx } from "../db";
import { emit, NODE } from "../events";
import { itemSourceOf, purgeExpiredSandboxes, settingsFor, type WorldRow } from "../worlds";
import { parseSupplierQuote } from "../agents/quoteParsing";
import { writeCounterOffer } from "../agents/writing";
import { mirrorPurchaseOrder } from "../connectors/zoho/service";
import { parseQuoteRules } from "@/domain/quoteParser";
import { buildReplenishmentRequest, round2 } from "@/domain/replenishment";
import { rankQuotes } from "@/domain/scoring";
import { shouldNegotiate, supplierCounterOffer } from "@/domain/negotiation";
import { approvalRoute } from "@/domain/policy";
import { assertTransition, statusForState } from "@/domain/stateMachine";
import { counterOfferMessage, counterOfferReply, rfqMessage, supplierReply, type SupplierPersona } from "@/domain/suppliers";
import type { ParsedQuote, Recommendation, ReplenishmentRequest, RunState, Strategy, WorldSettings } from "@/domain/types";

const FAR_FUTURE_MS = 100 * 365 * 24 * 3600 * 1000;

export interface TickOptions {
  /** Ignore the tick interval (manual "step" buttons, tests). */
  force?: boolean;
  /** Consume this item once, even if the simulator is paused. */
  consumeItemId?: string;
  consumeQty?: number;
  /** Skip consumption for this tick. */
  skipConsumption?: boolean;
}

export interface TickResult {
  ticked: boolean;
  tick?: number;
}

interface RunRow {
  id: string;
  world_id: string;
  run_number: number;
  item_id: string;
  state: RunState;
  request: ReplenishmentRequest;
  strategy: Strategy;
  recommended_supplier_id: string | null;
  recommendation: (Recommendation & { savings?: number; route?: string; routeReason?: string }) | null;
  attempts: number;
  state_entered_at: string;
}

interface Ctx {
  db: Db;
  world: WorldRow;
  settings: WorldSettings;
  now: Date;
}

// ------------------------------------------------------------------ tick

export async function tick(worldId: string, opts: TickOptions = {}): Promise<TickResult> {
  return withTx(async (db) => {
    // Claiming the tick takes the world row lock, so concurrent viewers produce one tick.
    // Background ticks use SKIP LOCKED: while one tick runs (AI calls can take seconds), other
    // viewers return at once instead of queueing. Deliberate actions (sell once, step) wait
    // for the lock instead, so a click is never silently dropped.
    const deliberate = !!opts.force || !!opts.consumeItemId;
    const claim = await db.query(
      `update public.worlds
          set last_tick_at = now(), tick_count = tick_count + 1, last_seen_at = now()
        where id = (
          select id from public.worlds
           where id = $1
             and ($2::boolean or last_tick_at is null
                  or last_tick_at <= now() - make_interval(secs => tick_interval_ms / 1000.0))
           for update ${deliberate ? "" : "skip locked"})
        returning *, now() as db_now`,
      [worldId, deliberate],
    );
    if (!claim.rowCount) return { ticked: false };
    const row = claim.rows[0];
    const world = { ...row, settings: settingsFor(row) } as WorldRow;
    const ctx: Ctx = { db, world, settings: world.settings, now: new Date(row.db_now) };

    if (opts.consumeItemId) await consume(ctx, opts.consumeItemId, opts.consumeQty);
    else if (world.sim_running && !opts.skipConsumption) await consume(ctx);

    await evaluateInventory(ctx);
    await advanceDueRuns(ctx);

    if (world.kind === "showcase" && world.tick_count % 50 === 0) await purgeExpiredSandboxes(db);
    return { ticked: true, tick: world.tick_count };
  });
}

// ------------------------------------------------------------------ consumption simulator

async function consume(ctx: Ctx, itemId?: string, qtyOverride?: number): Promise<void> {
  const { db, world } = ctx;
  const items = await db.query(
    `select id, name, sku, unit, available_qty, consumption_qty from public.items
      where world_id = $1 and source = $2 and archived_at is null and consumption_qty > 0
      order by sku for update`,
    [world.id, itemSourceOf(ctx.settings.inventorySource)],
  );
  if (!items.rowCount) return;
  // Deterministic round-robin: tick N consumes item N mod count.
  const item = itemId
    ? items.rows.find((i) => i.id === itemId)
    : items.rows[(Number(world.tick_count) - 1) % items.rows.length];
  if (!item) return;
  const wanted = qtyOverride ?? Number(item.consumption_qty);
  const before = Number(item.available_qty);
  const consumed = Math.min(wanted, before);
  const after = round2(before - consumed);

  await db.query(`update public.items set available_qty = $2, updated_at = now() where id = $1`, [item.id, after]);
  await db.query(
    `insert into public.consumption_events (world_id, item_id, requested_qty, consumed_qty, qty_before, qty_after, tick)
     values ($1,$2,$3,$4,$5,$6,$7)`,
    [world.id, item.id, wanted, consumed, before, after, world.tick_count],
  );
  if (consumed > 0) {
    await emit(db, {
      worldId: world.id,
      actor: "simulator",
      kind: "consumption",
      from: NODE.simulator,
      to: NODE.stock,
      label: `Sold ${consumed} ${item.unit} of ${item.name}`,
      detail: `${before} → ${after} ${item.unit} (simulated sale)`,
      data: { item_id: item.id, sku: item.sku, before, after, consumed },
    });
    await bumpStats(db, world.id, { consumed });
  }
  if (consumed < wanted) {
    await emit(db, {
      worldId: world.id,
      actor: "simulator",
      kind: "stockout",
      from: NODE.simulator,
      to: NODE.stock,
      label: `Lost sale: a customer wanted ${wanted} ${item.unit} of ${item.name}, only ${before} left`,
      data: { item_id: item.id, sku: item.sku, wanted, available: before },
      level: "warning",
    });
    await bumpStats(db, world.id, { lost_sales: 1 });
  }
}

// ------------------------------------------------------------------ Inventory Agent

async function evaluateInventory(ctx: Ctx): Promise<void> {
  const { db, world, now, settings } = ctx;
  const low = await db.query(
    `select i.* from public.items i
      where i.world_id = $1 and i.source = $4 and i.archived_at is null and i.available_qty <= i.reorder_point
        and not exists (select 1 from public.runs r where r.item_id = i.id and r.status = 'active')
        -- cooldown: don't re-raise straight after a person rejected it or it failed
        and not exists (select 1 from public.runs r where r.item_id = i.id and r.status in ('rejected', 'failed')
                          and r.completed_at > $2::timestamptz - make_interval(secs => $3))
      order by i.sku`,
    [world.id, now, settings.reraiseCooldownSeconds, itemSourceOf(settings.inventorySource)],
  );
  for (const i of low.rows) {
    const request = buildReplenishmentRequest(
      {
        id: i.id,
        sku: i.sku,
        name: i.name,
        unit: i.unit,
        availableQty: Number(i.available_qty),
        reorderPoint: Number(i.reorder_point),
        targetLevel: Number(i.target_level),
        consumptionQty: Number(i.consumption_qty),
        currency: i.currency,
      },
      now,
    );
    if (!request) continue;
    const num = await db.query<{ n: number }>(
      `select coalesce(max(run_number), 0) + 1 as n from public.runs where world_id = $1`,
      [world.id],
    );
    const runNumber = Number(num.rows[0].n);
    const inserted = await db.query<{ id: string }>(
      `insert into public.runs (world_id, run_number, item_id, state, request, strategy, next_action_at)
       values ($1,$2,$3,'low_stock_detected',$4,$5,$6)
       on conflict (item_id) where status = 'active' do nothing
       returning id`,
      [world.id, runNumber, i.id, JSON.stringify(request), settings.strategy, after(now, settings.stepDelayMs)],
    );
    if (!inserted.rowCount) continue; // duplicate prevention: an active run already exists
    const runId = inserted.rows[0].id;
    await db.query(
      `insert into public.run_transitions (run_id, from_state, to_state, actor) values ($1, null, 'low_stock_detected', 'inventory_agent')`,
      [runId],
    );
    await emit(db, {
      worldId: world.id,
      runId,
      actor: "inventory_agent",
      kind: "low_stock_detected",
      from: NODE.stock,
      to: NODE.inventoryAgent,
      label: `${i.name} is at ${request.current_quantity} ${i.unit} (reorder point ${request.reorder_point})`,
      detail: `Target ${request.target_quantity} − available ${request.current_quantity} = ${request.recommended_purchase_quantity} ${i.unit} to buy`,
      data: { run_number: runNumber, state: "low_stock_detected", request },
      level: "warning",
    });
    await bumpStats(db, world.id, { runs_started: 1 });
  }
}

// ------------------------------------------------------------------ run stepping

async function advanceDueRuns(ctx: Ctx): Promise<void> {
  const due = await ctx.db.query<RunRow>(
    `select * from public.runs
      where world_id = $1 and status = 'active' and next_action_at < $2
      order by next_action_at limit 10 for update skip locked`,
    [ctx.world.id, ctx.now],
  );
  for (const run of due.rows) {
    await ctx.db.query("savepoint step");
    try {
      await step(ctx, run);
      await ctx.db.query("release savepoint step");
    } catch (err) {
      await ctx.db.query("rollback to savepoint step");
      await recordStepError(ctx, run, err as Error);
    }
  }
}

async function recordStepError(ctx: Ctx, run: RunRow, err: Error): Promise<void> {
  const attempts = run.attempts + 1;
  console.error(`[engine] run ${run.id} step ${run.state} failed (attempt ${attempts}):`, err.message);
  if (attempts >= 3) {
    await transition(ctx, run, "failed", "workflow_engine", null, err.message);
    await emit(ctx.db, {
      worldId: ctx.world.id,
      runId: run.id,
      actor: "workflow_engine",
      kind: "run_failed",
      from: NODE.procurementAgent,
      to: null,
      label: `Run #${run.run_number} failed after 3 attempts`,
      detail: err.message,
      level: "error",
    });
  } else {
    // retry with backoff
    await ctx.db.query(
      `update public.runs set attempts = $2, last_error = $3, next_action_at = $4 where id = $1`,
      [run.id, attempts, err.message, after(ctx.now, 2000 * attempts)],
    );
  }
}

async function step(ctx: Ctx, run: RunRow): Promise<void> {
  switch (run.state) {
    case "low_stock_detected":
      return handOff(ctx, run);
    case "replenishment_requested":
      return sourceSuppliers(ctx, run);
    case "sourcing_suppliers":
      return sendRfqs(ctx, run);
    case "rfqs_generated":
      return collectQuotes(ctx, run);
    case "quotations_received":
      return parseQuotes(ctx, run);
    case "evaluating_quotations":
      return evaluate(ctx, run);
    case "negotiating":
      return negotiate(ctx, run);
    case "awaiting_approval":
      return policyApproval(ctx, run);
    case "approved":
      return createPurchaseOrder(ctx, run);
    case "purchase_order_created":
      return issuePurchaseOrder(ctx, run);
    case "awaiting_goods_receipt":
      return autoReceive(ctx, run);
    case "goods_received":
      return updateInventory(ctx, run);
    case "inventory_updated":
      return complete(ctx, run);
    default:
      // terminal states are never due; push them out of the queue
      await ctx.db.query(`update public.runs set next_action_at = $2 where id = $1`, [run.id, after(ctx.now, FAR_FUTURE_MS)]);
  }
}

async function handOff(ctx: Ctx, run: RunRow): Promise<void> {
  const r = run.request;
  await emit(ctx.db, {
    worldId: ctx.world.id,
    runId: run.id,
    actor: "inventory_agent",
    kind: "handoff",
    from: NODE.inventoryAgent,
    to: NODE.procurementAgent,
    label: `Replenishment request: ${r.recommended_purchase_quantity} ${r.unit} of ${r.item_name}`,
    detail: "Handed to the Procurement Agent by the workflow engine",
    data: { state: "replenishment_requested", request: r },
  });
  await transition(ctx, run, "replenishment_requested", "inventory_agent", ctx.settings.stepDelayMs);
}

async function candidateOffers(ctx: Ctx, run: RunRow) {
  const r = await ctx.db.query(
    `select o.*, s.code, s.name as supplier_name, s.status as supplier_status, s.persona
       from public.supplier_offers o join public.suppliers s on s.id = o.supplier_id
      where o.world_id = $1 and o.sku = $2 and s.status <> 'blocked'
      order by s.name`,
    [ctx.world.id, run.request.sku],
  );
  return r.rows;
}

async function sourceSuppliers(ctx: Ctx, run: RunRow): Promise<void> {
  const offers = await candidateOffers(ctx, run);
  if (offers.length === 0) {
    await emit(ctx.db, {
      worldId: ctx.world.id,
      runId: run.id,
      actor: "procurement_agent",
      kind: "no_suppliers",
      from: NODE.procurementAgent,
      label: `No supplier in the directory stocks ${run.request.sku}`,
      level: "error",
    });
    return transition(ctx, run, "failed", "procurement_agent", null, "No suppliers for this item");
  }
  await emit(ctx.db, {
    worldId: ctx.world.id,
    runId: run.id,
    actor: "procurement_agent",
    kind: "suppliers_found",
    from: NODE.procurementAgent,
    to: NODE.procurementAgent,
    label: `Found ${offers.length} suppliers that stock ${run.request.item_name}`,
    detail: offers.map((o) => o.supplier_name).join(", "),
    data: { state: "sourcing_suppliers", suppliers: offers.map((o) => ({ id: o.supplier_id, code: o.code, name: o.supplier_name })) },
  });
  await transition(ctx, run, "sourcing_suppliers", "procurement_agent", ctx.settings.stepDelayMs);
}

async function sendRfqs(ctx: Ctx, run: RunRow): Promise<void> {
  const offers = await candidateOffers(ctx, run);
  let i = 0;
  for (const o of offers) {
    i++;
    const ref = `RFQ-${pad(run.run_number)}-${String(i).padStart(2, "0")}`;
    const message = rfqMessage({
      supplierName: o.supplier_name,
      itemName: run.request.item_name,
      sku: run.request.sku,
      qty: run.request.recommended_purchase_quantity,
      unit: run.request.unit,
      rfqRef: ref,
      buyer: ctx.world.name,
    });
    await ctx.db.query(
      `insert into public.rfqs (run_id, supplier_id, requested_qty, message) values ($1,$2,$3,$4)
       on conflict (run_id, supplier_id) do nothing`,
      [run.id, o.supplier_id, run.request.recommended_purchase_quantity, message],
    );
    await emit(ctx.db, {
      worldId: ctx.world.id,
      runId: run.id,
      actor: "procurement_agent",
      kind: "rfq_sent",
      from: NODE.procurementAgent,
      to: NODE.supplier(o.code),
      label: `${ref} sent to ${o.supplier_name}`,
      detail: message,
      data: { state: "rfqs_generated", supplier_id: o.supplier_id, rfq_ref: ref, simulated: true },
    });
  }
  await transition(ctx, run, "rfqs_generated", "procurement_agent", ctx.settings.stepDelayMs * 1.5);
}

async function collectQuotes(ctx: Ctx, run: RunRow): Promise<void> {
  const offers = await candidateOffers(ctx, run);
  const rfqs = await ctx.db.query(`select id, supplier_id from public.rfqs where run_id = $1`, [run.id]);
  let i = 0;
  for (const o of offers) {
    i++;
    const rfq = rfqs.rows.find((r) => r.supplier_id === o.supplier_id);
    if (!rfq) continue;
    const ref = `RFQ-${pad(run.run_number)}-${String(i).padStart(2, "0")}`;
    const raw = supplierReply({
      persona: o.persona as SupplierPersona,
      supplierName: o.supplier_name,
      itemName: run.request.item_name,
      unit: run.request.unit,
      requestedQty: run.request.recommended_purchase_quantity,
      availableQty: Number(o.available_qty),
      unitPrice: Number(o.unit_price),
      leadDays: Number(o.lead_days),
      rfqRef: ref,
    });
    await ctx.db.query(
      `insert into public.quotes (run_id, rfq_id, supplier_id, round, raw_text, currency)
       values ($1,$2,$3,1,$4,$5) on conflict (rfq_id, round) do nothing`,
      [run.id, rfq.id, o.supplier_id, raw, o.currency],
    );
    await ctx.db.query(`update public.rfqs set status = 'replied' where id = $1`, [rfq.id]);
    await emit(ctx.db, {
      worldId: ctx.world.id,
      runId: run.id,
      actor: "supplier",
      kind: "quote_received",
      from: NODE.supplier(o.code),
      to: NODE.procurementAgent,
      label: `${o.supplier_name} replied`,
      detail: raw,
      data: { state: "quotations_received", supplier_id: o.supplier_id, simulated: true },
    });
  }
  await transition(ctx, run, "quotations_received", "procurement_agent", ctx.settings.stepDelayMs);
}

async function parseQuotes(ctx: Ctx, run: RunRow): Promise<void> {
  const quotes = await ctx.db.query(
    `select q.id, q.raw_text, q.supplier_id, s.name as supplier_name
       from public.quotes q join public.suppliers s on s.id = q.supplier_id
      where q.run_id = $1 and q.round = 1 and q.parsed_by is null`,
    [run.id],
  );
  const hint = { itemName: run.request.item_name, unit: run.request.unit, worldId: ctx.world.id };
  const results = await Promise.all(quotes.rows.map((q) => parseSupplierQuote(q.raw_text, hint)));
  for (let k = 0; k < quotes.rows.length; k++) {
    const q = quotes.rows[k];
    const res = results[k];
    if (res.ok) {
      const f = res.fields;
      await ctx.db.query(
        `update public.quotes set unit_price = $2, available_qty = $3, lead_days = $4, terms = $5,
                total_price = $6, parsed_by = $7, parse_ok = true where id = $1`,
        [q.id, f.unitPrice, f.availableQty, f.leadDays, f.terms, round2(f.unitPrice * run.request.recommended_purchase_quantity), res.parsedBy],
      );
      await emit(ctx.db, {
        worldId: ctx.world.id,
        runId: run.id,
        actor: "procurement_agent",
        kind: "quote_parsed",
        from: NODE.procurementAgent,
        to: NODE.procurementAgent,
        label: `Read ${q.supplier_name}'s quote: GHS ${f.unitPrice.toFixed(2)}/unit, up to ${f.availableQty} ${run.request.unit}, ${f.leadDays} days`,
        detail: res.parsedBy === "ai" ? "Extracted by the AI model, validated against the quote schema" : "Extracted by the rules parser",
        data: { state: "evaluating_quotations", supplier_id: q.supplier_id, parsed_by: res.parsedBy, fields: f },
      });
    } else {
      await ctx.db.query(`update public.quotes set parsed_by = $2, parse_ok = false where id = $1`, [q.id, res.parsedBy]);
      await emit(ctx.db, {
        worldId: ctx.world.id,
        runId: run.id,
        actor: "procurement_agent",
        kind: "quote_unreadable",
        from: NODE.procurementAgent,
        label: `Could not read ${q.supplier_name}'s quote; it is left out of the comparison`,
        detail: res.error,
        level: "warning",
      });
    }
  }
  await transition(ctx, run, "evaluating_quotations", "procurement_agent", ctx.settings.stepDelayMs);
}

/** The latest readable quote per supplier, as ParsedQuote. */
async function currentQuotes(ctx: Ctx, runId: string) {
  const r = await ctx.db.query(
    `select distinct on (q.supplier_id) q.*, s.name as supplier_name, s.code, s.status as supplier_status
       from public.quotes q join public.suppliers s on s.id = q.supplier_id
      where q.run_id = $1 and q.parse_ok
      order by q.supplier_id, q.round desc`,
    [runId],
  );
  return r.rows;
}

async function evaluate(ctx: Ctx, run: RunRow): Promise<void> {
  const rows = await currentQuotes(ctx, run.id);
  const qty = run.request.recommended_purchase_quantity;
  const parsed: ParsedQuote[] = rows.map((q) => ({
    supplierId: q.supplier_id,
    unitPrice: Number(q.unit_price),
    availableQty: Number(q.available_qty),
    leadDays: Number(q.lead_days),
    currency: q.currency,
    terms: q.terms ?? undefined,
  }));
  const rec = rankQuotes(parsed, qty, run.strategy, ctx.settings.weights);
  for (const q of rec.ranked) {
    const row = rows.find((r) => r.supplier_id === q.supplierId)!;
    await ctx.db.query(`update public.quotes set score = $2, rank = $3, total_price = $4 where id = $1`, [
      row.id,
      JSON.stringify(q.score ? { ...q.score, can_fulfil: q.canFulfil } : { can_fulfil: false, excluded: q.excludedReason }),
      q.rank,
      q.totalPrice,
    ]);
  }
  const nameOf = (id?: string) => rows.find((r) => r.supplier_id === id)?.supplier_name ?? "—";

  if (!rec.winner) {
    await saveRecommendation(ctx, run, rec, null);
    await emit(ctx.db, {
      worldId: ctx.world.id,
      runId: run.id,
      actor: "procurement_agent",
      kind: "no_eligible_quote",
      from: NODE.procurementAgent,
      label: `No supplier can fulfil ${qty} ${run.request.unit} of ${run.request.item_name}`,
      level: "error",
    });
    return transition(ctx, run, "failed", "procurement_agent", null, "No supplier can fulfil the full quantity");
  }

  const previousSavings = run.recommendation?.savings ?? 0;
  await saveRecommendation(ctx, run, rec, { savings: previousSavings });
  await emit(ctx.db, {
    worldId: ctx.world.id,
    runId: run.id,
    actor: "procurement_agent",
    kind: "quotes_compared",
    from: NODE.procurementAgent,
    to: NODE.procurementAgent,
    label: `Compared ${rec.ranked.length} quotes — ${nameOf(rec.winner.supplierId)} ranks first (${strategyLabel(run.strategy)})`,
    detail: rec.reasons.join(" "),
    data: {
      state: "evaluating_quotations",
      ranking: rec.ranked.map((q) => ({ supplier: nameOf(q.supplierId), total: q.totalPrice, lead_days: q.leadDays, score: q.score?.total ?? null, rank: q.rank })),
    },
  });

  const alreadyNegotiated = rows.some((r) => r.round === 2);
  if (ctx.settings.negotiationEnabled && !alreadyNegotiated && shouldNegotiate(rec)) {
    return transition(ctx, run, "negotiating", "procurement_agent", ctx.settings.stepDelayMs);
  }
  return enterApproval(ctx, run, rec);
}

async function negotiate(ctx: Ctx, run: RunRow): Promise<void> {
  const rec = run.recommendation!;
  const winner = rec.winner!;
  const cheapest = rec.cheapest!;
  const offer = (
    await ctx.db.query(
      `select o.floor_price, s.name, s.code, s.persona, r.id as rfq_id
         from public.supplier_offers o join public.suppliers s on s.id = o.supplier_id
         join public.rfqs r on r.supplier_id = s.id and r.run_id = $3
        where o.supplier_id = $1 and o.sku = $2`,
      [winner.supplierId, run.request.sku, run.id],
    )
  ).rows[0];
  const qty = run.request.recommended_purchase_quantity;
  const { text: ask, by: writtenBy } = await writeCounterOffer({
    supplierName: offer.name,
    itemName: run.request.item_name,
    qty,
    unit: run.request.unit,
    ownPrice: winner.unitPrice,
    competingPrice: cheapest.unitPrice,
    leadDays: winner.leadDays,
    buyer: ctx.world.name,
    worldId: ctx.world.id,
    fallback: counterOfferMessage({
      supplierName: offer.name,
      ownPrice: winner.unitPrice,
      competingPrice: cheapest.unitPrice,
      leadDays: winner.leadDays,
      qty,
      unit: run.request.unit,
    }),
  });
  await emit(ctx.db, {
    worldId: ctx.world.id,
    runId: run.id,
    actor: "procurement_agent",
    kind: "negotiation_sent",
    from: NODE.procurementAgent,
    to: NODE.supplier(offer.code),
    label: `Asked ${offer.name} to improve on GHS ${winner.unitPrice.toFixed(2)} (competing offer GHS ${cheapest.unitPrice.toFixed(2)})`,
    detail: ask,
    data: { state: "negotiating", simulated: true, written_by: writtenBy },
  });

  const newPrice = supplierCounterOffer(winner.unitPrice, cheapest.unitPrice, Number(offer.floor_price));
  const reply = counterOfferReply({ persona: offer.persona, ownPrice: winner.unitPrice, newPrice, qty, unit: run.request.unit });
  // Round-2 replies quote only a price; quantity and lead time carry over from round 1,
  // so the rules parser is enough here.
  const price = parseQuoteRules(reply).unitPrice ?? newPrice;
  await ctx.db.query(
    `insert into public.quotes (run_id, rfq_id, supplier_id, round, raw_text, unit_price, total_price, available_qty,
                                lead_days, currency, terms, parsed_by, parse_ok)
     values ($1,$2,$3,2,$4,$5,$6,$7,$8,$9,$10,$11,true) on conflict (rfq_id, round) do nothing`,
    [run.id, offer.rfq_id, winner.supplierId, reply, price, round2(price * qty), winner.availableQty, winner.leadDays, winner.currency, winner.terms ?? null, "rules"],
  );
  const savings = round2((winner.unitPrice - price) * qty);
  await emit(ctx.db, {
    worldId: ctx.world.id,
    runId: run.id,
    actor: "supplier",
    kind: "negotiation_reply",
    from: NODE.supplier(offer.code),
    to: NODE.procurementAgent,
    label:
      savings > 0
        ? `${offer.name} came down to GHS ${price.toFixed(2)} (was ${winner.unitPrice.toFixed(2)}) — saves GHS ${savings.toFixed(2)}`
        : `${offer.name} held at GHS ${winner.unitPrice.toFixed(2)}`,
    detail: reply,
    data: { state: "negotiating", savings, simulated: true },
    level: savings > 0 ? "success" : "info",
  });
  await ctx.db.query(`update public.runs set recommendation = jsonb_set(coalesce(recommendation,'{}'), '{savings}', to_jsonb($2::numeric)) where id = $1`, [run.id, savings]);
  run.recommendation = { ...rec, savings };
  // back to evaluation: re-rank with the round-2 price (no second negotiation), then approval
  await transition(ctx, run, "evaluating_quotations", "procurement_agent", ctx.settings.stepDelayMs);
}

async function enterApproval(ctx: Ctx, run: RunRow, rec: Recommendation): Promise<void> {
  const winner = rec.winner!;
  const supplier = (await ctx.db.query(`select name, status from public.suppliers where id = $1`, [winner.supplierId])).rows[0];
  const route = approvalRoute(winner.totalPrice, supplier.status, ctx.settings, await spentToday(ctx));
  await ctx.db.query(
    `update public.runs set recommendation = recommendation || jsonb_build_object('route', $2::text, 'routeReason', $3::text) where id = $1`,
    [run.id, route.route, route.reason],
  );
  await emit(ctx.db, {
    worldId: ctx.world.id,
    runId: run.id,
    actor: "procurement_agent",
    kind: "approval_requested",
    from: NODE.procurementAgent,
    to: NODE.approver,
    label: `Approval needed: GHS ${fmtMoney(winner.totalPrice)} to ${supplier.name} for ${run.request.recommended_purchase_quantity} ${run.request.unit}`,
    detail: route.route === "auto" ? `${route.reason} Auto-approving in ${ctx.settings.autoApproveDelaySeconds}s.` : `${route.reason} Waiting for a person.`,
    data: { state: "awaiting_approval", route: route.route, total: winner.totalPrice, supplier_id: winner.supplierId },
    level: "warning",
  });
  const wait = route.route === "auto" ? ctx.settings.autoApproveDelaySeconds * 1000 : FAR_FUTURE_MS;
  await transition(ctx, run, "awaiting_approval", "procurement_agent", wait);
}

async function policyApproval(ctx: Ctx, run: RunRow): Promise<void> {
  const rec = run.recommendation!;
  const winner = rec.winner!;
  const supplier = (await ctx.db.query(`select status from public.suppliers where id = $1`, [winner.supplierId])).rows[0];
  const route = approvalRoute(winner.totalPrice, supplier.status, ctx.settings, await spentToday(ctx));
  if (route.route !== "auto") {
    // settings changed while waiting: hand it to a person
    await ctx.db.query(`update public.runs set next_action_at = $2 where id = $1`, [run.id, after(ctx.now, FAR_FUTURE_MS)]);
    return;
  }
  await ctx.db.query(`insert into public.approvals (run_id, decision, decided_by, reason) values ($1,'approved','policy:auto',$2)`, [run.id, route.reason]);
  await emit(ctx.db, {
    worldId: ctx.world.id,
    runId: run.id,
    actor: "policy",
    kind: "approved",
    from: NODE.approver,
    to: NODE.procurementAgent,
    label: `Approved by policy`,
    detail: route.reason,
    data: { state: "approved", decided_by: "policy:auto" },
    level: "success",
  });
  await transition(ctx, run, "approved", "policy", ctx.settings.stepDelayMs);
}

async function createPurchaseOrder(ctx: Ctx, run: RunRow): Promise<void> {
  const rec = run.recommendation!;
  const winner = rec.winner!;
  // Validate again at order time (docs/03-domain.md "Approval rules").
  const approval = await ctx.db.query(`select 1 from public.approvals where run_id = $1 and decision = 'approved'`, [run.id]);
  if (!approval.rowCount) throw new Error("Refusing to create a purchase order without an approval record");
  if (!(winner.availableQty >= run.request.recommended_purchase_quantity)) throw new Error("Recommended supplier can no longer fulfil the quantity");

  const supplier = (await ctx.db.query(`select name, code from public.suppliers where id = $1`, [winner.supplierId])).rows[0];
  const poNumber = `PO-${pad(run.run_number)}`;
  const qty = run.request.recommended_purchase_quantity;
  await ctx.db.query(
    `insert into public.purchase_orders (world_id, run_id, supplier_id, po_number, quantity, unit_price, total_amount, currency, status, is_simulated, idempotency_key)
     values ($1,$2,$3,$4,$5,$6,$7,$8,'draft',true,$9)
     on conflict (idempotency_key) do nothing`,
    [ctx.world.id, run.id, winner.supplierId, poNumber, qty, winner.unitPrice, winner.totalPrice, winner.currency, `run:${run.id}`],
  );
  // ERP mirroring: a Zoho item bought from a Zoho vendor also becomes a purchase order in Zoho.
  const [po] = (await ctx.db.query(`select id from public.purchase_orders where run_id = $1`, [run.id])).rows;
  const mirror =
    ctx.settings.inventorySource === "zoho_inventory"
      ? await mirrorPurchaseOrder(ctx.db, { worldId: ctx.world.id, poId: po.id, poNumber, itemId: run.item_id, supplierId: winner.supplierId, quantity: qty, unitPrice: winner.unitPrice })
      : null;
  await emit(ctx.db, {
    worldId: ctx.world.id,
    runId: run.id,
    actor: "procurement_agent",
    kind: "po_created",
    from: NODE.procurementAgent,
    to: NODE.erp,
    label: `${poNumber} created: ${qty} ${run.request.unit} from ${supplier.name}, GHS ${fmtMoney(winner.totalPrice)}`,
    detail:
      mirror?.status === "created"
        ? `Also created in Zoho Inventory as ${mirror.number}`
        : mirror
          ? `Simulated purchase order; not sent to Zoho (${mirror.reason})`
          : "Simulated purchase order (demo mode)",
    data: { state: "purchase_order_created", po_number: poNumber, simulated: mirror?.status !== "created", zoho: mirror },
  });
  await bumpStats(ctx.db, ctx.world.id, { pos_created: 1 });
  await transition(ctx, run, "purchase_order_created", "procurement_agent", ctx.settings.stepDelayMs);
}

async function issuePurchaseOrder(ctx: Ctx, run: RunRow): Promise<void> {
  const po = (await ctx.db.query(`select * from public.purchase_orders where run_id = $1`, [run.id])).rows[0];
  const supplier = (await ctx.db.query(`select name, code from public.suppliers where id = $1`, [po.supplier_id])).rows[0];
  const leadDays = run.recommendation!.winner!.leadDays;
  const expected = after(ctx.now, leadDays * ctx.settings.simDaySeconds * 1000);
  await ctx.db.query(`update public.purchase_orders set status = 'issued', expected_at = $2 where id = $1`, [po.id, expected]);
  await emit(ctx.db, {
    worldId: ctx.world.id,
    runId: run.id,
    actor: "erp",
    kind: "po_sent",
    from: NODE.erp,
    to: NODE.supplier(supplier.code),
    label: `${po.po_number} sent to ${supplier.name} — delivery in ${leadDays} day${leadDays === 1 ? "" : "s"}`,
    detail: `1 simulated day = ${ctx.settings.simDaySeconds}s`,
    data: { state: "awaiting_goods_receipt", expected_at: expected.toISOString(), simulated: true },
  });
  const wait = ctx.settings.autoReceive ? expected.getTime() - ctx.now.getTime() : FAR_FUTURE_MS;
  await transition(ctx, run, "awaiting_goods_receipt", "erp", Math.max(wait, 0));
}

async function autoReceive(ctx: Ctx, run: RunRow): Promise<void> {
  if (!ctx.settings.autoReceive) {
    await ctx.db.query(`update public.runs set next_action_at = $2 where id = $1`, [run.id, after(ctx.now, FAR_FUTURE_MS)]);
    return;
  }
  await receiveGoods(ctx, run, null, "Receiving clerk (simulated)");
}

async function receiveGoods(ctx: Ctx, run: RunRow, receivedQty: number | null, by: string): Promise<void> {
  const po = (await ctx.db.query(`select * from public.purchase_orders where run_id = $1 for update`, [run.id])).rows[0];
  const qty = receivedQty ?? Number(po.quantity);
  const supplier = (await ctx.db.query(`select name, code from public.suppliers where id = $1`, [po.supplier_id])).rows[0];
  await ctx.db.query(`update public.purchase_orders set status = 'received', received_qty = $2, received_at = now() where id = $1`, [po.id, qty]);
  await emit(ctx.db, {
    worldId: ctx.world.id,
    runId: run.id,
    actor: "human",
    kind: "goods_received",
    from: NODE.supplier(supplier.code),
    to: NODE.stock,
    label: `${by} confirmed ${qty} ${run.request.unit} received from ${supplier.name}`,
    detail: `${po.po_number}`,
    data: { state: "goods_received", received_qty: qty, by },
    level: "success",
  });
  await transition(ctx, run, "goods_received", "human", ctx.settings.stepDelayMs / 2);
}

async function updateInventory(ctx: Ctx, run: RunRow): Promise<void> {
  const po = (await ctx.db.query(`select received_qty from public.purchase_orders where run_id = $1`, [run.id])).rows[0];
  const qty = Number(po.received_qty);
  const item = (
    await ctx.db.query(
      `update public.items i set available_qty = i.available_qty + $2,
              source_qty = case when i.source = 'internal' then i.source_qty + $2 else i.source_qty end,
              updated_at = now()
        from (select available_qty as before from public.items where id = $1) b
        where i.id = $1 returning b.before, i.available_qty, i.name, i.unit`,
      [run.item_id, qty],
    )
  ).rows[0];
  await emit(ctx.db, {
    worldId: ctx.world.id,
    runId: run.id,
    actor: "inventory_agent",
    kind: "stock_updated",
    from: NODE.stock,
    to: NODE.inventoryAgent,
    label: `${item.name}: ${Number(item.before)} → ${Number(item.available_qty)} ${item.unit}`,
    detail: ctx.settings.inventorySource === "internal" ? "Simulated stock updated" : "Nabira's simulated balance updated; the connected system's own stock is not changed",
    data: { state: "inventory_updated", before: Number(item.before), after: Number(item.available_qty) },
  });
  await transition(ctx, run, "inventory_updated", "inventory_agent", ctx.settings.stepDelayMs / 2);
}

async function complete(ctx: Ctx, run: RunRow): Promise<void> {
  const rec = run.recommendation!;
  await emit(ctx.db, {
    worldId: ctx.world.id,
    runId: run.id,
    actor: "workflow_engine",
    kind: "run_completed",
    from: NODE.inventoryAgent,
    to: null,
    label: `Run #${run.run_number} complete — ${run.request.item_name} restocked`,
    data: { state: "completed", total: rec.winner?.totalPrice, savings: rec.savings ?? 0 },
    level: "success",
  });
  await bumpStats(ctx.db, ctx.world.id, { runs_completed: 1, spend: rec.winner?.totalPrice ?? 0, savings: rec.savings ?? 0 });
  await transition(ctx, run, "completed", "workflow_engine", null);
}

// ------------------------------------------------------------------ human actions

export type ApprovalDecision = "approved" | "rejected" | "changes_requested";

export async function decideApproval(
  worldId: string,
  runId: string,
  input: { decision: ApprovalDecision; reason?: string; decidedBy: string; strategy?: Strategy },
): Promise<void> {
  await withTx(async (db) => {
    const ctx = await humanCtx(db, worldId);
    const run = await lockRun(db, worldId, runId);
    if (run.state !== "awaiting_approval") throw new ConflictError(`Run is ${run.state}, not awaiting approval`);
    await db.query(`insert into public.approvals (run_id, decision, decided_by, reason) values ($1,$2,$3,$4)`, [
      runId,
      input.decision,
      input.decidedBy,
      input.reason ?? null,
    ]);
    const supplierName = run.recommended_supplier_id
      ? (await db.query(`select name from public.suppliers where id = $1`, [run.recommended_supplier_id])).rows[0]?.name
      : "—";
    if (input.decision === "approved") {
      await emit(db, {
        worldId, runId, actor: "human", kind: "approved", from: NODE.approver, to: NODE.procurementAgent,
        label: `Approved by ${input.decidedBy === "visitor" ? "you" : input.decidedBy}`,
        detail: `Purchase from ${supplierName}`, data: { state: "approved", decided_by: input.decidedBy }, level: "success",
      });
      await transition(ctx, run, "approved", "human", ctx.settings.stepDelayMs);
    } else if (input.decision === "rejected") {
      await emit(db, {
        worldId, runId, actor: "human", kind: "rejected", from: NODE.approver, to: NODE.procurementAgent,
        label: `Purchase rejected — no order will be placed`, detail: input.reason ?? null,
        data: { state: "rejected", decided_by: input.decidedBy }, level: "error",
      });
      await transition(ctx, run, "rejected", "human", null);
    } else {
      const strategy = input.strategy ?? run.strategy;
      await db.query(`update public.runs set strategy = $2 where id = $1`, [runId, strategy]);
      run.strategy = strategy;
      await emit(db, {
        worldId, runId, actor: "human", kind: "changes_requested", from: NODE.approver, to: NODE.procurementAgent,
        label: `Changes requested — re-ranking by ${strategyLabel(strategy)}`, detail: input.reason ?? null,
        data: { state: "evaluating_quotations", strategy },
      });
      await transition(ctx, run, "evaluating_quotations", "human", ctx.settings.stepDelayMs);
    }
  });
}

export async function confirmReceipt(worldId: string, runId: string, receivedQty: number | null, by: string): Promise<void> {
  await withTx(async (db) => {
    const ctx = await humanCtx(db, worldId);
    const run = await lockRun(db, worldId, runId);
    if (run.state !== "awaiting_goods_receipt") throw new ConflictError(`Run is ${run.state}, not awaiting goods receipt`);
    if (receivedQty !== null && !(receivedQty > 0)) throw new ConflictError("Received quantity must be positive");
    await receiveGoods(ctx, run, receivedQty, by);
  });
}

export class ConflictError extends Error {}
export class NotFoundError extends Error {}

async function humanCtx(db: Db, worldId: string): Promise<Ctx> {
  const r = await db.query(`select *, now() as db_now from public.worlds where id = $1`, [worldId]);
  if (!r.rowCount) throw new NotFoundError("World not found");
  const world = { ...r.rows[0], settings: settingsFor(r.rows[0]) } as WorldRow;
  return { db, world, settings: world.settings, now: new Date(r.rows[0].db_now) };
}

async function lockRun(db: Db, worldId: string, runId: string): Promise<RunRow> {
  const r = await db.query<RunRow>(`select * from public.runs where id = $1 and world_id = $2 for update`, [runId, worldId]);
  if (!r.rowCount) throw new NotFoundError("Run not found");
  return r.rows[0];
}

// ------------------------------------------------------------------ helpers

async function transition(
  ctx: Ctx,
  run: RunRow,
  to: RunState,
  actor: string,
  delayMs: number | null,
  error?: string,
): Promise<void> {
  assertTransition(run.state, to);
  const status = statusForState(to);
  const next = delayMs === null ? after(ctx.now, FAR_FUTURE_MS) : after(ctx.now, delayMs);
  await ctx.db.query(
    `update public.runs set state = $2, status = $3, next_action_at = $4, state_entered_at = now(),
            attempts = 0, last_error = $5, completed_at = case when $3 <> 'active' then now() else null end
      where id = $1`,
    [run.id, to, status, next, error ?? null],
  );
  await ctx.db.query(`insert into public.run_transitions (run_id, from_state, to_state, actor) values ($1,$2,$3,$4)`, [run.id, run.state, to, actor]);
  run.state = to;
}

async function saveRecommendation(ctx: Ctx, run: RunRow, rec: Recommendation, extra: Record<string, unknown> | null): Promise<void> {
  const value = { ...rec, ...(extra ?? {}) };
  await ctx.db.query(`update public.runs set recommendation = $2, recommended_supplier_id = $3 where id = $1`, [
    run.id,
    JSON.stringify(value),
    rec.winner?.supplierId ?? null,
  ]);
  run.recommendation = value as RunRow["recommendation"];
  run.recommended_supplier_id = rec.winner?.supplierId ?? null;
}

/** Purchase orders created today (UTC) in this world, for the daily spend cap. */
async function spentToday(ctx: Ctx): Promise<number> {
  const r = await ctx.db.query<{ total: number }>(
    `select coalesce(sum(total_amount), 0) as total from public.purchase_orders
      where world_id = $1 and status <> 'cancelled' and created_at >= date_trunc('day', $2::timestamptz)`,
    [ctx.world.id, ctx.now],
  );
  return Number(r.rows[0].total);
}

async function bumpStats(db: Db, worldId: string, inc: Record<string, number>): Promise<void> {
  await db.query(
    `update public.worlds w set stats = w.stats || (
        select jsonb_object_agg(k, coalesce((w.stats->>k)::numeric, 0) + v::numeric)
          from jsonb_each_text($2::jsonb) as t(k, v))
      where id = $1`,
    [worldId, JSON.stringify(inc)],
  );
}

function after(now: Date, ms: number): Date {
  return new Date(now.getTime() + ms);
}

function pad(n: number): string {
  return String(n).padStart(4, "0");
}

function fmtMoney(n: number): string {
  return n.toLocaleString("en-GH", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function strategyLabel(s: Strategy): string {
  return s === "lowest_price" ? "lowest price" : s === "fastest_delivery" ? "fastest delivery" : "best overall value";
}

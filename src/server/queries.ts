// Read models for the API. Shapes are documented in docs/05-api.md.

import { query } from "./db";
import type { EventRow } from "./events";
import { itemSourceOf, settingsFor } from "./worlds";
import { daysOfCover, stockStatus } from "@/domain/replenishment";

export async function worldSummary(worldId: string) {
  const [w] = await query(`select * from public.worlds where id = $1`, [worldId]);
  if (!w) return null;
  const [counts] = await query(
    `select
       (select count(*) from public.items where world_id = $1)::int as items,
       (select count(*) from public.items where world_id = $1 and available_qty <= reorder_point)::int as below_reorder,
       (select count(*) from public.runs where world_id = $1 and status = 'active')::int as active_runs,
       (select count(*) from public.runs where world_id = $1 and state = 'awaiting_approval')::int as pending_approvals,
       (select count(*) from public.runs where world_id = $1 and state = 'awaiting_goods_receipt')::int as awaiting_receipt,
       (select count(*) from public.purchase_orders where world_id = $1)::int as purchase_orders,
       (select max(id) from public.events where world_id = $1) as last_event_id`,
    [worldId],
  );
  return {
    id: w.id,
    kind: w.kind,
    name: w.name,
    data_mode: w.data_mode,
    sim_running: w.sim_running,
    tick_interval_ms: w.tick_interval_ms,
    tick_count: w.tick_count,
    last_tick_at: w.last_tick_at,
    expires_at: w.expires_at,
    settings: settingsFor(w),
    stats: w.stats,
    counts,
  };
}

export async function listEvents(worldId: string, opts: { after?: number; limit: number; runId?: string; before?: number; actor?: string }) {
  const params: unknown[] = [worldId];
  let where = `world_id = $1`;
  if (opts.after !== undefined) {
    params.push(opts.after);
    where += ` and id > $${params.length}`;
  }
  if (opts.before !== undefined) {
    params.push(opts.before);
    where += ` and id < $${params.length}`;
  }
  if (opts.runId) {
    params.push(opts.runId);
    where += ` and run_id = $${params.length}`;
  }
  if (opts.actor) {
    params.push(opts.actor);
    where += ` and actor = $${params.length}`;
  }
  params.push(opts.limit);
  // with `after`: oldest first (a feed catching up); otherwise newest page, returned oldest first
  const order = opts.after !== undefined ? "asc" : "desc";
  const rows = await query<EventRow>(`select * from public.events where ${where} order by id ${order} limit $${params.length}`, params);
  return order === "desc" ? rows.reverse() : rows;
}

export async function listItems(worldId: string) {
  const [w] = await query(`select kind, settings, tick_interval_ms from public.worlds where id = $1`, [worldId]);
  const settings = settingsFor(w);
  const rows = await query(
    `select i.*,
            r.id as active_run_id, r.run_number as active_run_number, r.state as active_run_state
       from public.items i
       left join public.runs r on r.item_id = i.id and r.status = 'active'
      where i.world_id = $1 and i.source = $2 and i.archived_at is null
      order by i.sku`,
    [worldId, itemSourceOf(settings.inventorySource)],
  );
  const n = Math.max(rows.length, 1);
  // Round-robin consumption: each item is consumed once every n ticks.
  const ticksPerDay = (settings.simDaySeconds * 1000) / w.tick_interval_ms;
  return rows.map((i) => {
    const perDay = (Number(i.consumption_qty) * ticksPerDay) / n;
    return {
      id: i.id,
      sku: i.sku,
      name: i.name,
      category: i.category,
      unit: i.unit,
      source: i.source,
      external_id: i.external_id,
      source_qty: Number(i.source_qty),
      available_qty: Number(i.available_qty),
      reorder_point: Number(i.reorder_point),
      target_level: Number(i.target_level),
      consumption_qty: Number(i.consumption_qty),
      unit_cost: i.unit_cost === null ? null : Number(i.unit_cost),
      currency: i.currency,
      status: stockStatus({ availableQty: Number(i.available_qty), reorderPoint: Number(i.reorder_point) }, !!i.active_run_id),
      days_of_cover: daysOfCover(Number(i.available_qty), perDay),
      active_run: i.active_run_id ? { id: i.active_run_id, run_number: i.active_run_number, state: i.active_run_state } : null,
      last_synced_at: i.last_synced_at,
      updated_at: i.updated_at,
    };
  });
}

export async function itemDetail(worldId: string, itemId: string) {
  const [item] = (await listItems(worldId)).filter((i) => i.id === itemId);
  if (!item) return null;
  const [raw] = await query(`select raw from public.items where id = $1`, [itemId]);
  const consumption = await query(
    `select id, consumed_qty, requested_qty, qty_before, qty_after, created_at from public.consumption_events
      where item_id = $1 order by id desc limit 50`,
    [itemId],
  );
  const runs = await query(
    `select id, run_number, state, status, started_at, completed_at from public.runs where item_id = $1 order by run_number desc limit 20`,
    [itemId],
  );
  const adjustments = await query(
    `select id, delta, qty_before, qty_after, reason, note, actor, created_at from public.stock_adjustments
      where item_id = $1 order by id desc limit 20`,
    [itemId],
  );
  return { ...item, raw: raw?.raw ?? null, consumption: consumption.reverse(), runs, adjustments };
}

export async function listRuns(worldId: string, opts: { status?: string; limit: number }) {
  const params: unknown[] = [worldId, opts.limit];
  let where = `r.world_id = $1`;
  if (opts.status) {
    params.push(opts.status);
    where += ` and r.status = $3`;
  }
  return query(
    `select r.id, r.run_number, r.state, r.status, r.strategy, r.started_at, r.completed_at, r.state_entered_at, r.last_error,
            r.request, i.name as item_name, i.sku, i.unit,
            s.name as supplier_name,
            (r.recommendation->'winner'->>'totalPrice')::numeric as total,
            (r.recommendation->>'savings')::numeric as savings,
            r.recommendation->>'route' as approval_route
       from public.runs r
       join public.items i on i.id = r.item_id
       left join public.suppliers s on s.id = r.recommended_supplier_id
      where ${where}
      order by r.run_number desc limit $2`,
    params,
  );
}

export async function runDetail(worldId: string, runId: string) {
  const [run] = await query(
    `select r.*, i.name as item_name, i.sku, i.unit, s.name as supplier_name
       from public.runs r join public.items i on i.id = r.item_id
       left join public.suppliers s on s.id = r.recommended_supplier_id
      where r.id = $1 and r.world_id = $2`,
    [runId, worldId],
  );
  if (!run) return null;
  const [transitions, rfqs, quotes, approvals, purchaseOrders, events] = await Promise.all([
    query(`select from_state, to_state, actor, at from public.run_transitions where run_id = $1 order by id`, [runId]),
    query(
      `select f.id, f.supplier_id, s.name as supplier_name, f.requested_qty, f.message, f.status, f.sent_at, f.is_simulated
         from public.rfqs f join public.suppliers s on s.id = f.supplier_id where f.run_id = $1 order by s.name`,
      [runId],
    ),
    query(
      `select q.id, q.supplier_id, s.name as supplier_name, s.code as supplier_code, q.round, q.raw_text, q.unit_price, q.total_price,
              q.available_qty, q.lead_days, q.currency, q.terms, q.parsed_by, q.parse_ok, q.score, q.rank, q.is_simulated, q.received_at
         from public.quotes q join public.suppliers s on s.id = q.supplier_id where q.run_id = $1 order by q.round, q.rank nulls last, s.name`,
      [runId],
    ),
    query(`select decision, decided_by, reason, decided_at from public.approvals where run_id = $1 order by decided_at`, [runId]),
    query(`select * from public.purchase_orders where run_id = $1`, [runId]),
    listEvents(worldId, { runId, limit: 500 }),
  ]);
  return {
    id: run.id,
    run_number: run.run_number,
    state: run.state,
    status: run.status,
    strategy: run.strategy,
    item: { id: run.item_id, name: run.item_name, sku: run.sku, unit: run.unit },
    request: run.request,
    recommendation: run.recommendation,
    recommended_supplier: run.recommended_supplier_id ? { id: run.recommended_supplier_id, name: run.supplier_name } : null,
    ai: run.ai,
    started_at: run.started_at,
    completed_at: run.completed_at,
    state_entered_at: run.state_entered_at,
    last_error: run.last_error,
    transitions,
    rfqs,
    quotes,
    approvals,
    purchase_order: purchaseOrders[0] ?? null,
    events,
  };
}

export async function listSuppliers(worldId: string) {
  const suppliers = await query(`select * from public.suppliers where world_id = $1 order by name`, [worldId]);
  const offers = await query(
    `select o.supplier_id, o.sku, o.unit_price, o.available_qty, o.lead_days, o.currency, i.name as item_name, i.unit
       from public.supplier_offers o left join public.items i on i.world_id = o.world_id and i.sku = o.sku
      where o.world_id = $1 order by o.sku`,
    [worldId],
  );
  const stats = await query(
    `select supplier_id,
            count(*)::int as quotes,
            count(*) filter (where q.rank = 1)::int as times_ranked_first
       from public.quotes q join public.runs r on r.id = q.run_id
      where r.world_id = $1 and q.round = 1 group by supplier_id`,
    [worldId],
  );
  const pos = await query(
    `select supplier_id, count(*)::int as orders, coalesce(sum(total_amount), 0) as spend
       from public.purchase_orders where world_id = $1 group by supplier_id`,
    [worldId],
  );
  return suppliers.map((s) => ({
    id: s.id,
    code: s.code,
    name: s.name,
    location: s.location,
    contact_email: s.contact_email,
    phone: s.phone,
    source: s.source,
    is_simulated: s.is_simulated,
    status: s.status,
    rating: Number(s.rating),
    tone: s.persona?.tone ?? null,
    terms: s.persona?.terms ?? null,
    // floor_price is deliberately never returned: it is the simulated supplier's secret
    offers: offers
      .filter((o) => o.supplier_id === s.id)
      .map((o) => ({ sku: o.sku, item_name: o.item_name, unit: o.unit, unit_price: Number(o.unit_price), available_qty: Number(o.available_qty), lead_days: o.lead_days, currency: o.currency })),
    quotes: stats.find((x) => x.supplier_id === s.id)?.quotes ?? 0,
    times_ranked_first: stats.find((x) => x.supplier_id === s.id)?.times_ranked_first ?? 0,
    orders: pos.find((x) => x.supplier_id === s.id)?.orders ?? 0,
    spend: Number(pos.find((x) => x.supplier_id === s.id)?.spend ?? 0),
  }));
}

export async function listPurchaseOrders(worldId: string) {
  return query(
    `select p.*, s.name as supplier_name, i.name as item_name, i.unit, r.run_number
       from public.purchase_orders p
       join public.suppliers s on s.id = p.supplier_id
       join public.runs r on r.id = p.run_id
       join public.items i on i.id = r.item_id
      where p.world_id = $1 order by p.created_at desc limit 100`,
    [worldId],
  );
}

export async function agentStats(worldId: string) {
  const rows = await query(
    `select actor,
            count(*) filter (where at > now() - interval '1 hour')::int as events_last_hour,
            count(*)::int as events_total,
            max(at) as last_at
       from public.events where world_id = $1 group by actor`,
    [worldId],
  );
  const last = await query(
    `select distinct on (actor) actor, label, at from public.events where world_id = $1 order by actor, id desc`,
    [worldId],
  );
  const out: Record<string, { events_last_hour: number; events_total: number; last_event: { label: string; at: string } | null }> = {};
  for (const r of rows) {
    const l = last.find((x) => x.actor === r.actor);
    out[r.actor] = { events_last_hour: r.events_last_hour, events_total: r.events_total, last_event: l ? { label: l.label, at: l.at } : null };
  }
  return out;
}

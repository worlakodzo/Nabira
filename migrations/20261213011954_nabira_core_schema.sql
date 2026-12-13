-- nabira core schema
--
-- Access model: the browser never talks to Postgres. Every read and write goes
-- through Next.js route handlers, which connect as amplify_admin via
-- @aws-amplifygen3/db-js. So every table has RLS enabled and NO grants to
-- anon/authenticated: the public Data API can see nothing. See docs/04-data-model.md.

-- ---------------------------------------------------------------- worlds
-- A world is an isolated copy of the whole simulation: the public 'showcase'
-- world, or a private per-visitor 'sandbox' (id = sbx_<random>).
create table public.worlds (
  id                text primary key,
  kind              text not null check (kind in ('showcase', 'sandbox')),
  name              text not null,
  data_mode         text not null default 'demo' check (data_mode in ('demo', 'connected')),
  sim_running       boolean not null default true,
  tick_interval_ms  integer not null default 3000 check (tick_interval_ms between 500 and 60000),
  tick_count        bigint not null default 0,
  last_tick_at      timestamptz,
  -- policy + strategy settings (see docs/03-domain.md "World settings")
  settings          jsonb not null default '{}'::jsonb,
  -- counters for the KPI strip
  stats             jsonb not null default '{}'::jsonb,
  created_at        timestamptz not null default now(),
  expires_at        timestamptz,
  last_seen_at      timestamptz not null default now()
);
create index worlds_kind_idx on public.worlds (kind);
create index worlds_expires_idx on public.worlds (expires_at) where expires_at is not null;
alter table public.worlds enable row level security;

-- ---------------------------------------------------------------- items
create table public.items (
  id                   uuid primary key default gen_random_uuid(),
  world_id             text not null references public.worlds(id) on delete cascade,
  source               text not null check (source in ('demo', 'csv', 'zoho')),
  external_id          text,
  name                 text not null,
  sku                  text not null,
  category             text,
  unit                 text not null default 'unit',
  -- quantity the external system last reported (Zoho/CSV); equals available_qty for demo
  source_qty           numeric(14,2) not null default 0,
  -- working balance the agents act on (simulated overlay in connected mode)
  available_qty        numeric(14,2) not null default 0 check (available_qty >= 0),
  reorder_point        numeric(14,2) not null default 0 check (reorder_point >= 0),
  target_level         numeric(14,2) not null default 0 check (target_level >= 0),
  consumption_qty      numeric(14,2) not null default 0 check (consumption_qty >= 0),
  unit_cost            numeric(14,2),
  currency             text not null default 'GHS',
  raw                  jsonb,
  last_synced_at       timestamptz,
  created_at           timestamptz not null default now(),
  updated_at           timestamptz not null default now(),
  unique (world_id, sku)
);
create index items_world_idx on public.items (world_id);
alter table public.items enable row level security;

-- ---------------------------------------------------------------- suppliers
create table public.suppliers (
  id                   uuid primary key default gen_random_uuid(),
  world_id             text not null references public.worlds(id) on delete cascade,
  code                 text not null,                 -- stable seed key, e.g. 'kumasi-cement-depot'
  name                 text not null,
  location             text,
  contact_email        text,
  phone                text,
  source               text not null default 'demo' check (source in ('demo', 'zoho')),
  external_vendor_id   text,
  is_simulated         boolean not null default true,
  status               text not null default 'approved' check (status in ('approved', 'on_hold', 'blocked')),
  rating               numeric(3,2) not null default 4.0,
  -- simulated reply behaviour: tone, floor discount, reply delay (docs/03-domain.md "Supplier personas")
  persona              jsonb not null default '{}'::jsonb,
  created_at           timestamptz not null default now(),
  unique (world_id, code)
);
create index suppliers_world_idx on public.suppliers (world_id);
alter table public.suppliers enable row level security;

-- what each supplier can sell: the ground truth the simulated quotes come from
create table public.supplier_offers (
  id                   uuid primary key default gen_random_uuid(),
  world_id             text not null references public.worlds(id) on delete cascade,
  supplier_id          uuid not null references public.suppliers(id) on delete cascade,
  sku                  text not null,
  unit_price           numeric(14,2) not null check (unit_price > 0),
  floor_price          numeric(14,2) not null check (floor_price > 0),
  available_qty        numeric(14,2) not null check (available_qty >= 0),
  lead_days            integer not null check (lead_days >= 0),
  currency             text not null default 'GHS',
  unique (supplier_id, sku)
);
create index supplier_offers_world_sku_idx on public.supplier_offers (world_id, sku);
alter table public.supplier_offers enable row level security;

-- ---------------------------------------------------------------- runs (replenishment workflows)
create table public.runs (
  id                       uuid primary key default gen_random_uuid(),
  world_id                 text not null references public.worlds(id) on delete cascade,
  run_number               integer not null,
  item_id                  uuid not null references public.items(id) on delete cascade,
  state                    text not null,
  status                   text not null default 'active'
                             check (status in ('active', 'completed', 'rejected', 'failed', 'cancelled')),
  -- the structured replenishment request the Inventory Agent handed over
  request                  jsonb not null,
  strategy                 text not null default 'best_value'
                             check (strategy in ('best_value', 'lowest_price', 'fastest_delivery')),
  recommended_supplier_id  uuid references public.suppliers(id),
  recommendation           jsonb,       -- ranking + reasons, deterministic
  ai                       jsonb not null default '{}'::jsonb,   -- cached AI explanations
  next_action_at           timestamptz not null default now(),
  state_entered_at         timestamptz not null default now(),
  attempts                 integer not null default 0,
  last_error               text,
  started_at               timestamptz not null default now(),
  completed_at             timestamptz,
  unique (world_id, run_number)
);
create index runs_world_status_idx on public.runs (world_id, status, next_action_at);
-- duplicate prevention: at most one active run per item
create unique index runs_one_active_per_item on public.runs (item_id) where status = 'active';
alter table public.runs enable row level security;

create table public.run_transitions (
  id            bigint generated always as identity primary key,
  run_id        uuid not null references public.runs(id) on delete cascade,
  from_state    text,
  to_state      text not null,
  actor         text not null,
  at            timestamptz not null default now()
);
create index run_transitions_run_idx on public.run_transitions (run_id, id);
alter table public.run_transitions enable row level security;

-- ---------------------------------------------------------------- RFQs and quotes
create table public.rfqs (
  id                 uuid primary key default gen_random_uuid(),
  run_id             uuid not null references public.runs(id) on delete cascade,
  supplier_id        uuid not null references public.suppliers(id) on delete cascade,
  requested_qty      numeric(14,2) not null,
  message            text not null,
  status             text not null default 'sent' check (status in ('sent', 'replied', 'declined')),
  is_simulated       boolean not null default true,
  sent_at            timestamptz not null default now(),
  unique (run_id, supplier_id)
);
alter table public.rfqs enable row level security;

create table public.quotes (
  id                 uuid primary key default gen_random_uuid(),
  run_id             uuid not null references public.runs(id) on delete cascade,
  rfq_id             uuid not null references public.rfqs(id) on delete cascade,
  supplier_id        uuid not null references public.suppliers(id) on delete cascade,
  round              integer not null default 1 check (round in (1, 2)),
  raw_text           text not null,                  -- the supplier's message as received
  unit_price         numeric(14,2),
  total_price        numeric(14,2),
  available_qty      numeric(14,2),
  lead_days          integer,
  currency           text not null default 'GHS',
  terms              text,
  parsed_by          text check (parsed_by in ('ai', 'rules')),
  parse_ok           boolean not null default false,
  score              jsonb,
  rank               integer,
  is_simulated       boolean not null default true,
  received_at        timestamptz not null default now(),
  unique (rfq_id, round)
);
create index quotes_run_idx on public.quotes (run_id);
alter table public.quotes enable row level security;

-- ---------------------------------------------------------------- approvals and purchase orders
create table public.approvals (
  id            uuid primary key default gen_random_uuid(),
  run_id        uuid not null references public.runs(id) on delete cascade,
  decision      text not null check (decision in ('approved', 'rejected', 'changes_requested')),
  decided_by    text not null,         -- 'policy:auto' | 'visitor' | 'owner:<email>'
  reason        text,
  decided_at    timestamptz not null default now()
);
create index approvals_run_idx on public.approvals (run_id);
alter table public.approvals enable row level security;

create table public.purchase_orders (
  id                  uuid primary key default gen_random_uuid(),
  world_id            text not null references public.worlds(id) on delete cascade,
  run_id              uuid not null references public.runs(id) on delete cascade,
  supplier_id         uuid not null references public.suppliers(id),
  po_number           text not null,
  quantity            numeric(14,2) not null check (quantity > 0),
  unit_price          numeric(14,2) not null,
  total_amount        numeric(14,2) not null,
  currency            text not null default 'GHS',
  status              text not null check (status in ('draft', 'issued', 'received', 'cancelled')),
  is_simulated        boolean not null default true,
  external_system     text,             -- 'zoho' when mirrored
  external_po_id      text,
  external_error      text,
  -- one PO per run, ever: retries can't double-order
  idempotency_key     text not null unique,
  expected_at         timestamptz,
  received_qty        numeric(14,2),
  received_at         timestamptz,
  created_at          timestamptz not null default now()
);
create index purchase_orders_world_idx on public.purchase_orders (world_id, created_at desc);
alter table public.purchase_orders enable row level security;

-- ---------------------------------------------------------------- simulation + audit
create table public.consumption_events (
  id               bigint generated always as identity primary key,
  world_id         text not null references public.worlds(id) on delete cascade,
  item_id          uuid not null references public.items(id) on delete cascade,
  requested_qty    numeric(14,2) not null,
  consumed_qty     numeric(14,2) not null,
  qty_before       numeric(14,2) not null,
  qty_after        numeric(14,2) not null,
  tick             bigint not null,
  created_at       timestamptz not null default now()
);
create index consumption_events_item_idx on public.consumption_events (item_id, id desc);
alter table public.consumption_events enable row level security;

-- The live feed. The browser polls GET /api/w/:world/events?after=<id>.
create table public.events (
  id            bigint generated always as identity primary key,
  world_id      text not null references public.worlds(id) on delete cascade,
  run_id        uuid references public.runs(id) on delete set null,
  at            timestamptz not null default now(),
  actor         text not null,       -- simulator | inventory_agent | procurement_agent | workflow_engine | human | policy | supplier | erp
  kind          text not null,       -- docs/05-api.md "Event kinds"
  from_node     text,                -- canvas node ids, e.g. 'agent:inventory'
  to_node       text,
  label         text not null,
  detail        text,
  data          jsonb not null default '{}'::jsonb,
  level         text not null default 'info' check (level in ('info', 'success', 'warning', 'error'))
);
create index events_world_cursor_idx on public.events (world_id, id);
create index events_run_idx on public.events (run_id, id);
alter table public.events enable row level security;

-- ---------------------------------------------------------------- integrations
create table public.integrations (
  id                     uuid primary key default gen_random_uuid(),
  world_id               text not null references public.worlds(id) on delete cascade,
  provider               text not null check (provider in ('zoho_inventory', 'csv')),
  status                 text not null default 'disconnected'
                           check (status in ('connected', 'disconnected', 'error', 'syncing')),
  external_org_id        text,
  external_org_name      text,
  data_center            text,
  last_synced_at         timestamptz,
  last_sync_result       jsonb,
  last_error             text,
  created_at             timestamptz not null default now(),
  updated_at             timestamptz not null default now(),
  unique (world_id, provider)
);
alter table public.integrations enable row level security;

-- OAuth tokens live outside the Data API's schema and are AES-256-GCM encrypted
-- by the app (NABIRA_ENCRYPTION_KEY) before they are written.
create schema private;
create table private.integration_secrets (
  integration_id         uuid primary key references public.integrations(id) on delete cascade,
  ciphertext             text not null,
  updated_at             timestamptz not null default now()
);
alter table private.integration_secrets enable row level security;

-- ---------------------------------------------------------------- agent chat + rate limits
create table public.agent_chats (
  id            bigint generated always as identity primary key,
  world_id      text not null references public.worlds(id) on delete cascade,
  agent_id      text not null,
  role          text not null check (role in ('user', 'assistant')),
  content       text not null,
  created_at    timestamptz not null default now()
);
create index agent_chats_world_agent_idx on public.agent_chats (world_id, agent_id, id);
alter table public.agent_chats enable row level security;

create table public.rate_limits (
  bucket        text primary key,     -- e.g. 'chat:<ip-hash>:<yyyy-mm-dd-hh>'
  count         integer not null default 0,
  expires_at    timestamptz not null
);
alter table public.rate_limits enable row level security;

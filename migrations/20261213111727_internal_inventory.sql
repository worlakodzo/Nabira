-- internal inventory
--
-- Nabira's own inventory is now the default source of items ("internal").
-- Connected systems (Zoho, CSV) are optional sources chosen in world settings.

alter table public.items drop constraint items_source_check;
update public.items set source = 'internal' where source = 'demo';
alter table public.items add constraint items_source_check check (source in ('internal', 'csv', 'zoho'));

-- archived items are hidden and never consumed or replenished; history is kept
alter table public.items add column archived_at timestamptz;
create index items_world_active_idx on public.items (world_id) where archived_at is null;

-- every manual stock change on the internal inventory, with its reason
create table public.stock_adjustments (
  id            bigint generated always as identity primary key,
  world_id      text not null references public.worlds(id) on delete cascade,
  item_id       uuid not null references public.items(id) on delete cascade,
  delta         numeric(14,2) not null check (delta <> 0),
  qty_before    numeric(14,2) not null,
  qty_after     numeric(14,2) not null check (qty_after >= 0),
  reason        text not null check (reason in ('count_correction', 'damaged', 'returned', 'received_outside', 'other')),
  note          text,
  actor         text not null,
  created_at    timestamptz not null default now()
);
create index stock_adjustments_item_idx on public.stock_adjustments (item_id, id desc);
alter table public.stock_adjustments enable row level security;

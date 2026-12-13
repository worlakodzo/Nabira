-- sku unique per source
--
-- Each inventory source (internal, csv, zoho) is its own catalogue, so the same SKU
-- may exist once per source. Archived items no longer block their SKU.

alter table public.items drop constraint items_world_id_sku_key;
create unique index items_world_source_sku_active on public.items (world_id, source, sku) where archived_at is null;

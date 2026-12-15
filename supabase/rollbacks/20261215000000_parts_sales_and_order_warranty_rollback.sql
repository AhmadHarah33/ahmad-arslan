-- Manual rollback for 20261215000000_parts_sales_and_order_warranty.sql.
-- Deleting sales puts their stock back (the stock trigger), so run this FIRST:
--   delete from public.part_sales;
-- then the rest. Lives outside migrations/ on purpose.
drop function if exists public.save_part_sale(uuid, uuid, uuid, text, text, text, text, text, text, jsonb);
drop table if exists public.part_sale_items;
drop table if exists public.part_sales;
drop table if exists public.buyers;
drop function if exists public.part_sale_items_stock();
drop function if exists public.part_sale_items_lock();
drop function if exists public.part_sales_lock();
drop function if exists public.part_sale_set_number();
drop sequence if exists public.part_sale_seq;
alter table public.order_list_items drop constraint if exists order_list_items_warranty_range;
alter table public.order_list_items drop column if exists warranty_quantity;

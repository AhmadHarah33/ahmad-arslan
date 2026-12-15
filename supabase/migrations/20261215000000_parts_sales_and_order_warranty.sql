-- =============================================================================
-- 1. Order lists: how many of a line's pieces are claimed under warranty.
-- 2. Direct spare-part sales (no task): buyers, sales, sale lines, stock
--    taken out automatically, "accountant confirmed" flag, SL-2026-0001 number.
--
-- Purely additive: one column, three tables, one sequence, functions and
-- triggers. Nothing existing changes. Head and organizer only (is_approver()).
-- =============================================================================

-- ---------------------------------------------------------------- 1. orders
alter table public.order_list_items
  add column if not exists warranty_quantity int not null default 0;

alter table public.order_list_items
  drop constraint if exists order_list_items_warranty_range;
alter table public.order_list_items
  add constraint order_list_items_warranty_range
  check (warranty_quantity >= 0 and warranty_quantity <= quantity);

-- ---------------------------------------------------------------- 2. buyers
-- People who only bought a part. Kept apart from customers on purpose: they
-- have no machine, so they should never clutter the customer list.
create table if not exists public.buyers (
  id         uuid primary key default gen_random_uuid(),
  name       text not null,
  phone      text not null default '',
  company    text not null default '',
  address    text not null default '',
  created_by uuid references auth.users (id) on delete set null default auth.uid(),
  created_at timestamptz not null default now()
);
create index if not exists buyers_name_idx on public.buyers (lower(name));
create index if not exists buyers_phone_idx on public.buyers (phone);

-- ---------------------------------------------------------------- sales
create sequence if not exists public.part_sale_seq;

create table if not exists public.part_sales (
  id           uuid primary key default gen_random_uuid(),
  number       text not null unique,
  customer_id  uuid references public.customers (id) on delete set null,
  buyer_id     uuid references public.buyers (id) on delete set null,
  -- Snapshot, so an old receipt reads the way it did even if the person changes.
  buyer_name    text not null,
  buyer_phone   text not null default '',
  buyer_company text not null default '',
  buyer_address text not null default '',
  currency      text not null default 'TRY' check (currency in ('TRY', 'EUR')),
  notes         text not null default '',
  accountant_confirmed_at timestamptz,
  accountant_confirmed_by uuid references auth.users (id) on delete set null,
  created_by   uuid references auth.users (id) on delete set null default auth.uid(),
  created_at   timestamptz not null default now()
);
create index if not exists part_sales_created_idx on public.part_sales (created_at desc);
create index if not exists part_sales_open_idx
  on public.part_sales (created_at) where accountant_confirmed_at is null;

create table if not exists public.part_sale_items (
  id            uuid primary key default gen_random_uuid(),
  sale_id       uuid not null references public.part_sales (id) on delete cascade,
  spare_part_id uuid references public.spare_parts (id) on delete set null,
  position      int  not null default 0,
  part_number   text not null default '',
  name          text not null,
  quantity      int  not null check (quantity > 0 and quantity <= 100000),
  unit_price    numeric(12,2) not null default 0 check (unit_price >= 0),
  -- A piece given under warranty: free, price counts as 0.
  warranty      boolean not null default false
);
create index if not exists part_sale_items_sale_idx on public.part_sale_items (sale_id, position);
create index if not exists part_sale_items_part_idx on public.part_sale_items (spare_part_id);

-- Number: SL-2026-0001 (same style as SR-2026-0001).
create or replace function public.part_sale_set_number()
returns trigger language plpgsql as $$
begin
  NEW.number := 'SL-' || to_char(now(), 'YYYY') || '-'
                || lpad(nextval('public.part_sale_seq')::text, 4, '0');
  return NEW;
end;
$$;
drop trigger if exists part_sales_number on public.part_sales;
create trigger part_sales_number before insert on public.part_sales
  for each row execute function public.part_sale_set_number();

-- Once the accountant has confirmed a sale only the head may change or undo it.
create or replace function public.part_sales_lock()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if OLD.accountant_confirmed_at is not null and not public.is_head() then
    raise exception 'This sale is confirmed by the accountant. Only the head can change it.';
  end if;
  if TG_OP = 'DELETE' then return OLD; end if;
  -- Who confirmed, and when, is set here, never trusted from the client.
  if NEW.accountant_confirmed_at is distinct from OLD.accountant_confirmed_at then
    if NEW.accountant_confirmed_at is null then
      NEW.accountant_confirmed_by := null;
    else
      NEW.accountant_confirmed_at := now();
      NEW.accountant_confirmed_by := auth.uid();
    end if;
  end if;
  return NEW;
end;
$$;
drop trigger if exists part_sales_lock_trg on public.part_sales;
create trigger part_sales_lock_trg before update or delete on public.part_sales
  for each row execute function public.part_sales_lock();

-- Lines of a confirmed sale are locked the same way.
create or replace function public.part_sale_items_lock()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  sid uuid := coalesce(case when TG_OP = 'DELETE' then OLD.sale_id else NEW.sale_id end, null);
  confirmed timestamptz;
begin
  select accountant_confirmed_at into confirmed from public.part_sales where id = sid;
  -- Deleting a whole sale cascades here after the parent row is gone: no row, no lock.
  if confirmed is not null and not public.is_head() then
    raise exception 'This sale is confirmed by the accountant. Only the head can change it.';
  end if;
  return case when TG_OP = 'DELETE' then OLD else NEW end;
end;
$$;
drop trigger if exists part_sale_items_lock_trg on public.part_sale_items;
create trigger part_sale_items_lock_trg before insert or update or delete on public.part_sale_items
  for each row execute function public.part_sale_items_lock();

-- Stock follows the lines. A sale larger than the stock is refused (and the
-- whole save rolls back, because save_part_sale runs in one transaction).
create or replace function public.part_sale_items_stock()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  have int;
begin
  if TG_OP in ('UPDATE', 'DELETE') and OLD.spare_part_id is not null then
    update public.spare_parts set quantity = quantity + OLD.quantity where id = OLD.spare_part_id;
  end if;
  if TG_OP in ('INSERT', 'UPDATE') and NEW.spare_part_id is not null then
    select quantity into have from public.spare_parts where id = NEW.spare_part_id for update;
    if have is null then
      raise exception 'Part not found.';
    end if;
    if have < NEW.quantity then
      raise exception 'Not enough stock for % (in stock %, needed %).',
        coalesce(nullif(NEW.part_number, ''), NEW.name), have, NEW.quantity;
    end if;
    update public.spare_parts set quantity = quantity - NEW.quantity where id = NEW.spare_part_id;
  end if;
  return null;
end;
$$;
drop trigger if exists part_sale_items_stock_trg on public.part_sale_items;
create trigger part_sale_items_stock_trg after insert or update or delete on public.part_sale_items
  for each row execute function public.part_sale_items_stock();

-- ---------------------------------------------------------------- RLS
alter table public.buyers          enable row level security;
alter table public.part_sales      enable row level security;
alter table public.part_sale_items enable row level security;

drop policy if exists "buyers managers" on public.buyers;
create policy "buyers managers" on public.buyers
  for all to authenticated using (public.is_approver()) with check (public.is_approver());
drop policy if exists "part_sales managers" on public.part_sales;
create policy "part_sales managers" on public.part_sales
  for all to authenticated using (public.is_approver()) with check (public.is_approver());
drop policy if exists "part_sale_items managers" on public.part_sale_items;
create policy "part_sale_items managers" on public.part_sale_items
  for all to authenticated using (public.is_approver()) with check (public.is_approver());

drop trigger if exists audit_buyers on public.buyers;
create trigger audit_buyers after insert or update or delete on public.buyers
  for each row execute function public.audit_row();
drop trigger if exists audit_part_sales on public.part_sales;
create trigger audit_part_sales after insert or update or delete on public.part_sales
  for each row execute function public.audit_row();

-- ---------------------------------------------------------------- save
-- One call, one transaction: buyer, sale, lines, stock. p_id null = new sale.
-- Runs as the caller, so RLS and the lock triggers apply to them.
create or replace function public.save_part_sale(
  p_id          uuid,
  p_customer_id uuid,
  p_buyer_id    uuid,
  p_name        text,
  p_phone       text,
  p_company     text,
  p_address     text,
  p_currency    text,
  p_notes       text,
  p_lines       jsonb
) returns uuid
language plpgsql
as $$
declare
  sid uuid := p_id;
  bid uuid := p_buyer_id;
  line jsonb;
  part record;
  pos int := 0;
begin
  if not public.is_approver() then
    raise exception 'Only the head or the organizer can sell parts.';
  end if;
  if coalesce(trim(p_name), '') = '' then
    raise exception 'Buyer name is required.';
  end if;
  if jsonb_typeof(p_lines) <> 'array' or jsonb_array_length(p_lines) = 0 then
    raise exception 'Pick at least one part.';
  end if;

  -- A brand-new person: name + phone are required, and they are saved so the
  -- next sale finds them. Same phone = same buyer.
  if p_customer_id is null and bid is null then
    if coalesce(trim(p_phone), '') = '' then
      raise exception 'A new buyer needs a phone number.';
    end if;
    select id into bid from public.buyers where phone = trim(p_phone) limit 1;
    if bid is null then
      insert into public.buyers (name, phone, company, address)
      values (trim(p_name), trim(p_phone), coalesce(trim(p_company), ''), coalesce(trim(p_address), ''))
      returning id into bid;
    end if;
  end if;

  if sid is null then
    insert into public.part_sales
      (customer_id, buyer_id, buyer_name, buyer_phone, buyer_company, buyer_address, currency, notes)
    values
      (p_customer_id, bid, trim(p_name), coalesce(trim(p_phone), ''), coalesce(trim(p_company), ''),
       coalesce(trim(p_address), ''), p_currency, coalesce(trim(p_notes), ''))
    returning id into sid;
  else
    update public.part_sales set
      customer_id = p_customer_id, buyer_id = bid,
      buyer_name = trim(p_name), buyer_phone = coalesce(trim(p_phone), ''),
      buyer_company = coalesce(trim(p_company), ''), buyer_address = coalesce(trim(p_address), ''),
      currency = p_currency, notes = coalesce(trim(p_notes), '')
    where id = sid;
    if not found then raise exception 'Sale not found.'; end if;
    -- Old lines go first so their stock comes back before the new ones are taken.
    delete from public.part_sale_items where sale_id = sid;
  end if;

  for line in select * from jsonb_array_elements(p_lines) loop
    select id, name, part_number into part
      from public.spare_parts where id = (line ->> 'spare_part_id')::uuid;
    if part.id is null then raise exception 'A selected part no longer exists.'; end if;
    insert into public.part_sale_items
      (sale_id, spare_part_id, position, part_number, name, quantity, unit_price, warranty)
    values
      (sid, part.id, pos, part.part_number, part.name,
       (line ->> 'quantity')::int,
       case when coalesce((line ->> 'warranty')::boolean, false) then 0
            else coalesce((line ->> 'unit_price')::numeric, 0) end,
       coalesce((line ->> 'warranty')::boolean, false));
    pos := pos + 1;
  end loop;

  return sid;
end;
$$;

grant execute on function public.save_part_sale(uuid, uuid, uuid, text, text, text, text, text, text, jsonb) to authenticated;

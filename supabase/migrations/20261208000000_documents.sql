-- =============================================================================
-- Documents: free-form letters, records, quotes… that anyone can write and
-- export as a PDF on the company letterhead.
--
-- * Private to the writer unless they switch on "shared", then everyone
--   signed in can read it. Only the writer edits or deletes it.
-- * body is plain text with a few simple marks (# heading, - list, **bold**,
--   | table |); the app renders it, never as raw HTML.
-- * number (BLG-2026-0001) is given when the document is created and never
--   changes, so a printed copy can be referred to.
-- =============================================================================

create sequence if not exists public.document_seq;

create table if not exists public.documents (
  id          uuid primary key default gen_random_uuid(),
  number      text unique,
  title       text not null default '',
  body        text not null default '',
  customer_id uuid references public.customers (id) on delete set null,
  shared      boolean not null default false,
  created_by  uuid references public.profiles (id) on delete set null default auth.uid(),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  constraint documents_size_ok check (length(title) <= 200 and length(body) <= 100000)
);

create index if not exists documents_owner_idx on public.documents (created_by, updated_at desc);
create index if not exists documents_shared_idx on public.documents (updated_at desc) where shared;
create index if not exists documents_customer_idx on public.documents (customer_id) where customer_id is not null;

create or replace function public.document_guard()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if TG_OP = 'INSERT' then
    NEW.created_by := auth.uid();
    NEW.created_at := now();
    NEW.number := 'BLG-' || to_char(now(), 'YYYY') || '-'
                  || lpad(nextval('public.document_seq')::text, 4, '0');
  else
    NEW.id := OLD.id;
    NEW.number := OLD.number;
    NEW.created_by := OLD.created_by;
    NEW.created_at := OLD.created_at;
  end if;
  NEW.updated_at := now();
  return NEW;
end;
$$;

drop trigger if exists documents_guard on public.documents;
create trigger documents_guard
  before insert or update on public.documents
  for each row execute function public.document_guard();

alter table public.documents enable row level security;

drop policy if exists "documents read" on public.documents;
create policy "documents read" on public.documents
  for select to authenticated
  using (created_by = auth.uid() or shared);

drop policy if exists "documents insert" on public.documents;
create policy "documents insert" on public.documents
  for insert to authenticated
  with check (auth.uid() is not null);

drop policy if exists "documents update own" on public.documents;
create policy "documents update own" on public.documents
  for update to authenticated
  using (created_by = auth.uid())
  with check (created_by = auth.uid());

drop policy if exists "documents delete own" on public.documents;
create policy "documents delete own" on public.documents
  for delete to authenticated
  using (created_by = auth.uid());

grant select, insert, update, delete on public.documents to authenticated;
grant usage on sequence public.document_seq to authenticated;

-- =============================================================================
-- 1. Extra work hours (fazla mesai)
--
-- An engineer writes down extra time: the day, when they started and left,
-- where (at a customer or at the office) and what it was for. The head
-- approves or rejects each entry; only approved hours count in the totals.
--
--   pending ──head──▶ approved
--          └─head──▶ rejected (with a reason)
--
-- Engineers see and change only their own entries, and only while pending.
-- The head sees everyone's.
-- =============================================================================
create table if not exists public.overtime_entries (
  id             uuid primary key default gen_random_uuid(),
  profile_id     uuid not null references public.profiles (id) on delete cascade default auth.uid(),
  work_date      date not null,
  start_time     time not null,
  end_time       time not null,          -- earlier than start = past midnight
  minutes        integer not null default 0,
  place          text not null default 'site' check (place in ('site', 'office')),
  customer_id    uuid references public.customers (id) on delete set null,
  note           text not null default '' check (length(note) <= 2000),
  status         text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  decided_by     uuid references public.profiles (id) on delete set null,
  decided_at     timestamptz,
  decision_note  text not null default '' check (length(decision_note) <= 1000),
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  constraint overtime_not_empty check (end_time <> start_time)
);

create index if not exists overtime_profile_date_idx on public.overtime_entries (profile_id, work_date desc);
create index if not exists overtime_pending_idx on public.overtime_entries (status) where status = 'pending';

alter table public.overtime_entries enable row level security;

drop policy if exists "overtime read own or head" on public.overtime_entries;
create policy "overtime read own or head" on public.overtime_entries
  for select to authenticated using (profile_id = auth.uid() or public.is_head());

drop policy if exists "overtime insert own" on public.overtime_entries;
create policy "overtime insert own" on public.overtime_entries
  for insert to authenticated with check (profile_id = auth.uid());

drop policy if exists "overtime update own or head" on public.overtime_entries;
create policy "overtime update own or head" on public.overtime_entries
  for update to authenticated
  using (profile_id = auth.uid() or public.is_head())
  with check (profile_id = auth.uid() or public.is_head());

drop policy if exists "overtime delete own pending or head" on public.overtime_entries;
create policy "overtime delete own pending or head" on public.overtime_entries
  for delete to authenticated
  using ((profile_id = auth.uid() and status = 'pending') or public.is_head());

-- Minutes, and who may change what.
create or replace function public.overtime_guard()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  head boolean := public.is_head();
begin
  NEW.minutes := (((extract(epoch from (NEW.end_time - NEW.start_time)) / 60)::int) + 1440) % 1440;
  NEW.updated_at := now();

  if TG_OP = 'INSERT' then
    NEW.status := 'pending';
    NEW.decided_by := null;
    NEW.decided_at := null;
    NEW.decision_note := '';
    return NEW;
  end if;

  if NEW.profile_id is distinct from OLD.profile_id or NEW.created_at is distinct from OLD.created_at then
    raise exception 'An entry cannot be moved to someone else.';
  end if;

  if NEW.status is distinct from OLD.status
     or NEW.decision_note is distinct from OLD.decision_note then
    if not head then
      raise exception 'Only the head can approve extra hours.';
    end if;
    if NEW.status = 'rejected' and btrim(NEW.decision_note) = '' then
      raise exception 'Write why the hours are rejected.';
    end if;
    NEW.decided_by := case when NEW.status = 'pending' then null else auth.uid() end;
    NEW.decided_at := case when NEW.status = 'pending' then null else now() end;
  else
    NEW.decided_by := OLD.decided_by;
    NEW.decided_at := OLD.decided_at;
  end if;

  -- After a decision the hours themselves are fixed (the head can still
  -- re-open it by setting it back to pending).
  if OLD.status <> 'pending' and NEW.status <> 'pending'
     and (NEW.work_date is distinct from OLD.work_date
          or NEW.start_time is distinct from OLD.start_time
          or NEW.end_time is distinct from OLD.end_time
          or NEW.place is distinct from OLD.place
          or NEW.customer_id is distinct from OLD.customer_id
          or NEW.note is distinct from OLD.note) then
    raise exception 'This entry is already decided and can no longer be changed.';
  end if;

  return NEW;
end;
$$;

drop trigger if exists overtime_entries_guard on public.overtime_entries;
create trigger overtime_entries_guard
  before insert or update on public.overtime_entries
  for each row execute function public.overtime_guard();

drop trigger if exists audit_overtime_entries on public.overtime_entries;
create trigger audit_overtime_entries after insert or update or delete on public.overtime_entries
  for each row execute function public.audit_row();

-- Bell: the head hears about new entries, the engineer about the decision.
-- Language-neutral; the app words it from `kind`.
create or replace function public.notify_overtime()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  who  text;
  info text;
begin
  select coalesce(nullif(full_name, ''), first_name, '?') into who from public.profiles where id = NEW.profile_id;
  info := to_char(NEW.work_date, 'DD.MM.YYYY') || ' · '
          || to_char(NEW.start_time, 'HH24:MI') || '–' || to_char(NEW.end_time, 'HH24:MI')
          || ' (' || (NEW.minutes / 60) || ':' || lpad((NEW.minutes % 60)::text, 2, '0') || ')';

  if TG_OP = 'INSERT' then
    insert into public.notifications (recipient_id, kind, title, body)
    select p.id, 'overtime_new', who, info
      from public.profiles p
     where p.role = 'head' and p.id <> NEW.profile_id;
  elsif NEW.status is distinct from OLD.status and NEW.status in ('approved', 'rejected')
        and NEW.decided_by is distinct from NEW.profile_id then
    insert into public.notifications (recipient_id, kind, title, body)
    values (NEW.profile_id, 'overtime_' || NEW.status, info,
            case when NEW.status = 'rejected' then left(NEW.decision_note, 200) else '' end);
  end if;
  return NEW;
end;
$$;

drop trigger if exists overtime_entries_notify on public.overtime_entries;
create trigger overtime_entries_notify
  after insert or update on public.overtime_entries
  for each row execute function public.notify_overtime();

-- =============================================================================
-- 2. Photos on service reports
--
-- The head can add a "Photos" field to a report template. The pictures go to
-- a private bucket under <report id>/…; staff read them with short-lived
-- signed links, and the customer's signing page signs them on the server.
-- Nobody deletes them from the app: once a report is signed, its photos are
-- part of the record. (Taking a photo off a draft just drops it from the
-- report.)
-- =============================================================================
insert into storage.buckets (id, name, public)
values ('report-photos', 'report-photos', false)
on conflict (id) do nothing;

drop policy if exists "report photos read" on storage.objects;
create policy "report photos read" on storage.objects
  for select to authenticated using (bucket_id = 'report-photos');

drop policy if exists "report photos add to draft" on storage.objects;
create policy "report photos add to draft" on storage.objects
  for insert to authenticated with check (
    bucket_id = 'report-photos'
    and exists (
      select 1 from public.service_reports r
       where r.id::text = (storage.foldername(name))[1] and r.status = 'draft'
    )
  );

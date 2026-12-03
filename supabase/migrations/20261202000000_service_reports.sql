-- =============================================================================
-- Service reports (servis raporu): one signed record per visit.
--
-- A task can have several reports (diagnose on one visit, fit the part on the
-- next). Life of a report:
--
--   draft ──engineer signs──▶ awaiting_customer ──customer signs──▶ signed
--                                              └──customer refuses──▶ refused
--
-- * While it is a draft anyone may edit or delete it (same "everyone" rule as
--   tasks).
-- * When the engineer signs, the report gets its number (SR-2026-0001) and the
--   content is frozen: complaint, findings, work done, parts, customer and
--   machine details can no longer change. Only the customer's part (signature,
--   name, title, comment) is still open.
-- * Once the customer has signed (or refused) the whole row is locked.
--
-- The customer signs either on the engineer's phone, or later through a
-- private link (/sign/<token>). Only a SHA-256 hash of that token is stored;
-- the link page runs on the server with the service role, so customers never
-- need an account and never touch the table directly.
--
-- Purely additive: two new tables, one sequence, functions and triggers. Nothing
-- existing is changed.
-- =============================================================================

create sequence if not exists public.service_report_seq;

create table if not exists public.service_reports (
  id                    uuid primary key default gen_random_uuid(),
  task_id               uuid not null references public.tasks (id) on delete cascade,
  number                text unique,
  status                text not null default 'draft'
                          check (status in ('draft', 'awaiting_customer', 'signed', 'refused')),

  -- The visit
  visit_date            date not null default current_date,
  arrived_at            time,
  left_at               time,
  visit_type            text not null default 'repair'
                          check (visit_type in ('installation', 'maintenance', 'repair', 'warranty', 'training', 'other')),
  complaint             text not null default '',
  findings              text not null default '',
  work_done             text not null default '',
  recommendations       text not null default '',
  result                text not null default 'fixed'
                          check (result in ('fixed', 'partly_fixed', 'waiting_part', 'revisit', 'not_fixed')),
  checklist             jsonb not null default '[]'::jsonb,  -- [{ "key": "...", "done": true }]

  -- Copied from the task / customer / machine when the engineer signs, so the
  -- report keeps saying what was true on the day even if the records change.
  info                  jsonb not null default '{}'::jsonb,  -- customer, city, brand, model, serial, contact
  parts                 jsonb not null default '[]'::jsonb,  -- [{ "name": "...", "quantity": 1 }]

  -- Engineer
  engineer_id           uuid references public.profiles (id) on delete set null,
  engineer_name         text not null default '',
  engineer_signature    text,          -- PNG data URL
  engineer_signed_at    timestamptz,

  -- Customer
  customer_name         text not null default '',
  customer_title        text not null default '',
  customer_signature    text,          -- PNG data URL
  customer_signed_at    timestamptz,
  customer_sign_method  text check (customer_sign_method in ('on_site', 'link')),
  customer_comment      text not null default '',
  signer_ip             text,
  signer_agent          text,

  -- Signature link
  sign_token_hash       text unique,
  sign_token_expires_at timestamptz,
  link_sent_at          timestamptz,

  created_by            uuid references public.profiles (id) on delete set null default auth.uid(),
  created_at            timestamptz not null default now(),
  updated_at            timestamptz not null default now(),

  constraint service_reports_sig_size check (
    coalesce(length(engineer_signature), 0) <= 400000
    and coalesce(length(customer_signature), 0) <= 400000
  ),
  constraint service_reports_text_size check (
    length(complaint) <= 5000 and length(findings) <= 5000
    and length(work_done) <= 5000 and length(recommendations) <= 5000
    and length(customer_comment) <= 2000
  )
);

create index if not exists service_reports_task_idx on public.service_reports (task_id);
create index if not exists service_reports_status_idx on public.service_reports (status)
  where status = 'awaiting_customer';

alter table public.service_reports enable row level security;

drop policy if exists "service_reports read" on public.service_reports;
create policy "service_reports read" on public.service_reports
  for select to authenticated using (true);

drop policy if exists "service_reports insert" on public.service_reports;
create policy "service_reports insert" on public.service_reports
  for insert to authenticated with check (true);

drop policy if exists "service_reports update" on public.service_reports;
create policy "service_reports update" on public.service_reports
  for update to authenticated using (true) with check (true);

-- Only drafts can be deleted; an issued report is a record, not a scratch pad.
drop policy if exists "service_reports delete draft" on public.service_reports;
create policy "service_reports delete draft" on public.service_reports
  for delete to authenticated using (status = 'draft');

-- ---------------------------------------------------------------------------
-- Lock + numbering. Runs for every writer, including the service role used by
-- the public signing page.
-- ---------------------------------------------------------------------------
create or replace function public.service_report_guard()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  NEW.updated_at := now();

  if TG_OP = 'INSERT' then
    if NEW.status <> 'draft' or NEW.engineer_signed_at is not null or NEW.number is not null then
      raise exception 'A new report starts as a draft.';
    end if;
    return NEW;
  end if;

  -- Fully locked once the customer has answered.
  if OLD.status in ('signed', 'refused') then
    raise exception 'This report is signed and locked.';
  end if;

  if NEW.task_id is distinct from OLD.task_id or NEW.created_at is distinct from OLD.created_at
     or NEW.created_by is distinct from OLD.created_by then
    raise exception 'A report cannot be moved to another task.';
  end if;

  if OLD.engineer_signed_at is not null then
    -- Issued: the content is frozen.
    if NEW.number is distinct from OLD.number
       or NEW.visit_date is distinct from OLD.visit_date
       or NEW.arrived_at is distinct from OLD.arrived_at
       or NEW.left_at is distinct from OLD.left_at
       or NEW.visit_type is distinct from OLD.visit_type
       or NEW.complaint is distinct from OLD.complaint
       or NEW.findings is distinct from OLD.findings
       or NEW.work_done is distinct from OLD.work_done
       or NEW.recommendations is distinct from OLD.recommendations
       or NEW.result is distinct from OLD.result
       or NEW.checklist is distinct from OLD.checklist
       or NEW.info is distinct from OLD.info
       or NEW.parts is distinct from OLD.parts
       or NEW.engineer_id is distinct from OLD.engineer_id
       or NEW.engineer_name is distinct from OLD.engineer_name
       or NEW.engineer_signature is distinct from OLD.engineer_signature
       or NEW.engineer_signed_at is distinct from OLD.engineer_signed_at then
      raise exception 'This report is signed by the engineer and can no longer be changed.';
    end if;
  elsif NEW.engineer_signed_at is not null then
    -- The engineer is signing now: issue the number and wait for the customer.
    if coalesce(NEW.engineer_signature, '') = '' then
      raise exception 'The engineer signature is missing.';
    end if;
    if btrim(NEW.work_done) = '' then
      raise exception 'Write what was done before signing.';
    end if;
    NEW.engineer_signed_at := now();
    NEW.number := 'SR-' || to_char(now(), 'YYYY') || '-'
                  || lpad(nextval('public.service_report_seq')::text, 4, '0');
    if NEW.status = 'draft' then
      NEW.status := 'awaiting_customer';
    end if;
  else
    -- Still a draft: no customer answer and no link yet.
    if NEW.status <> 'draft' then
      raise exception 'The engineer has to sign the report first.';
    end if;
    if NEW.customer_signature is not null or NEW.sign_token_hash is not null then
      raise exception 'The engineer has to sign the report first.';
    end if;
  end if;

  -- The customer's answer.
  if NEW.status = 'signed' then
    if coalesce(NEW.customer_signature, '') = '' or btrim(NEW.customer_name) = '' then
      raise exception 'The customer name and signature are required.';
    end if;
    NEW.customer_signed_at := now();
  elsif NEW.status = 'refused' then
    if btrim(NEW.customer_comment) = '' then
      raise exception 'Write why the customer did not sign.';
    end if;
    NEW.customer_signed_at := now();
  end if;

  return NEW;
end;
$$;

drop trigger if exists service_reports_guard on public.service_reports;
create trigger service_reports_guard
  before insert or update on public.service_reports
  for each row execute function public.service_report_guard();

-- Audit trail, same as the other business tables.
drop trigger if exists audit_service_reports on public.service_reports;
create trigger audit_service_reports after insert or update or delete on public.service_reports
  for each row execute function public.audit_row();

-- =============================================================================
-- Notifications: the bell in the app. One row per person per event.
-- =============================================================================
create table if not exists public.notifications (
  id            uuid primary key default gen_random_uuid(),
  recipient_id  uuid not null references public.profiles (id) on delete cascade,
  kind          text not null,
  title         text not null,
  body          text not null default '',
  task_id       uuid references public.tasks (id) on delete cascade,
  report_id     uuid references public.service_reports (id) on delete cascade,
  read_at       timestamptz,
  created_at    timestamptz not null default now()
);

create index if not exists notifications_recipient_idx
  on public.notifications (recipient_id, created_at desc);

alter table public.notifications enable row level security;

drop policy if exists "notifications own read" on public.notifications;
create policy "notifications own read" on public.notifications
  for select to authenticated using (recipient_id = auth.uid());

drop policy if exists "notifications own update" on public.notifications;
create policy "notifications own update" on public.notifications
  for update to authenticated
  using (recipient_id = auth.uid()) with check (recipient_id = auth.uid());

drop policy if exists "notifications own delete" on public.notifications;
create policy "notifications own delete" on public.notifications
  for delete to authenticated using (recipient_id = auth.uid());
-- No insert policy: rows are only written by the trigger below.

-- When a customer answers through the link, tell the report's engineer, the
-- task's assignees, and the head(s) / organizer.
create or replace function public.notify_service_report_answer()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  ttl text;
  msg text;
begin
  if NEW.status is not distinct from OLD.status or NEW.status not in ('signed', 'refused')
     or NEW.customer_sign_method is distinct from 'link' then
    return NEW;
  end if;

  -- Language-neutral: the app words it from `kind` in the reader's language.
  ttl := NEW.number;
  msg := coalesce(nullif(NEW.customer_name, ''), '?')
         || coalesce(' (' || nullif(NEW.info->>'customer', '') || ')', '');
  if NEW.status = 'refused' then
    msg := msg || ' — ' || left(NEW.customer_comment, 200);
  end if;

  insert into public.notifications (recipient_id, kind, title, body, task_id, report_id)
  select distinct p.id, 'report_' || NEW.status, ttl, msg, NEW.task_id, NEW.id
    from public.profiles p
   where p.id = NEW.engineer_id
      or p.id in (select profile_id from public.task_assignees where task_id = NEW.task_id)
      or p.role in ('head', 'organizer');

  return NEW;
end;
$$;

drop trigger if exists service_reports_notify on public.service_reports;
create trigger service_reports_notify
  after update on public.service_reports
  for each row execute function public.notify_service_report_answer();

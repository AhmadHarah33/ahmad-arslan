-- =============================================================================
-- Service reports: several engineers, head re-open, cancel.
--
-- * engineers: the engineers on the visit, each signing for themselves:
--     [{ "id": "<profile>", "name": "...", "signature": "data:image/png…",
--        "signed_at": "…" }]
--   The report is issued (number, waiting for the customer) when every one of
--   them has signed. engineer_id / engineer_name / engineer_signature keep the
--   first engineer, for older code and lists.
-- * The head can re-open a report that is waiting for the customer: it goes
--   back to a draft with its number, every engineer signature is cleared (they
--   sign again) and any signing link stops working.
-- * The head can cancel a numbered report (İptal edildi) with a reason. It
--   stays in the list with its number; drafts without a number can still be
--   deleted.
-- =============================================================================

alter table public.service_reports
  add column if not exists engineers     jsonb not null default '[]'::jsonb,
  add column if not exists cancel_reason text not null default '',
  add column if not exists cancelled_at  timestamptz,
  add column if not exists cancelled_by  uuid references public.profiles (id) on delete set null;

alter table public.service_reports drop constraint if exists service_reports_status_check;
alter table public.service_reports add constraint service_reports_status_check
  check (status in ('draft', 'awaiting_customer', 'signed', 'refused', 'cancelled'));

alter table public.service_reports drop constraint if exists service_reports_engineers_ok;
alter table public.service_reports add constraint service_reports_engineers_ok check (
  jsonb_typeof(engineers) = 'array' and jsonb_array_length(engineers) <= 8
  and length(engineers::text) <= 3300000 and length(cancel_reason) <= 1000
);

-- Only drafts that never got a number can be deleted; a numbered one is cancelled.
drop policy if exists "service_reports delete draft" on public.service_reports;
create policy "service_reports delete draft" on public.service_reports
  for delete to authenticated using (status = 'draft' and number is null);

-- Existing reports: their one engineer becomes the list (guard off for this).
alter table public.service_reports disable trigger service_reports_guard;
alter table public.service_reports disable trigger service_reports_left_date_guard;
update public.service_reports
   set engineers = case
         when engineer_id is null and engineer_name = '' then '[]'::jsonb
         else jsonb_build_array(jsonb_strip_nulls(jsonb_build_object(
                'id', engineer_id, 'name', engineer_name,
                'signature', engineer_signature, 'signed_at', engineer_signed_at)))
       end
 where engineers = '[]'::jsonb;
alter table public.service_reports enable trigger service_reports_guard;
alter table public.service_reports enable trigger service_reports_left_date_guard;

-- The engineers without their signatures.
create or replace function public.report_engineers_unsigned(x jsonb)
returns jsonb
language sql
immutable
as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', e->>'id', 'name', coalesce(e->>'name', ''))), '[]'::jsonb)
    from jsonb_array_elements(coalesce(x, '[]'::jsonb)) e
$$;

create or replace function public.service_report_guard()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  reason text;
begin
  NEW.updated_at := now();

  if TG_OP = 'INSERT' then
    if NEW.status <> 'draft' or NEW.engineer_signed_at is not null or NEW.number is not null then
      raise exception 'A new report starts as a draft.';
    end if;
    NEW.engineers := public.report_engineers_unsigned(NEW.engineers);
    NEW.engineer_signature := null;
    return NEW;
  end if;

  -- Fully locked once the customer has answered, or it was cancelled.
  if OLD.status in ('signed', 'refused', 'cancelled') then
    raise exception 'This report is closed and locked.';
  end if;

  if NEW.task_id is distinct from OLD.task_id or NEW.created_at is distinct from OLD.created_at
     or NEW.created_by is distinct from OLD.created_by then
    raise exception 'A report cannot be moved to another task.';
  end if;

  -- Head: cancel a numbered report. Nothing else changes.
  if NEW.status = 'cancelled' then
    if not public.is_head() then
      raise exception 'Only the head can cancel a report.';
    end if;
    if OLD.number is null then
      raise exception 'A draft without a number is deleted, not cancelled.';
    end if;
    reason := btrim(coalesce(NEW.cancel_reason, ''));
    if reason = '' then
      raise exception 'Write why the report is cancelled.';
    end if;
    NEW := OLD;
    NEW.status := 'cancelled';
    NEW.cancel_reason := left(reason, 1000);
    NEW.cancelled_at := now();
    NEW.cancelled_by := auth.uid();
    NEW.sign_token_hash := null;
    NEW.sign_token_expires_at := null;
    NEW.updated_at := now();
    return NEW;
  end if;

  -- Head: re-open a report waiting for the customer. Back to a draft with
  -- its number; the engineers sign again; the old link stops working.
  if OLD.engineer_signed_at is not null and NEW.status = 'draft' then
    if not public.is_head() then
      raise exception 'Only the head can change a report after the engineers signed.';
    end if;
    NEW := OLD;
    NEW.status := 'draft';
    NEW.engineer_signed_at := null;
    NEW.engineer_signature := null;
    NEW.engineers := public.report_engineers_unsigned(OLD.engineers);
    NEW.sign_token_hash := null;
    NEW.sign_token_expires_at := null;
    NEW.link_sent_at := null;
    NEW.updated_at := now();
    return NEW;
  end if;

  if OLD.engineer_signed_at is not null then
    -- Issued: the content is frozen.
    if NEW.number is distinct from OLD.number
       or NEW.visit_date is distinct from OLD.visit_date
       or NEW.left_date is distinct from OLD.left_date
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
       or NEW.template is distinct from OLD.template
       or NEW.template_id is distinct from OLD.template_id
       or NEW.answers is distinct from OLD.answers
       or NEW.engineers is distinct from OLD.engineers
       or NEW.engineer_id is distinct from OLD.engineer_id
       or NEW.engineer_name is distinct from OLD.engineer_name
       or NEW.engineer_signature is distinct from OLD.engineer_signature
       or NEW.engineer_signed_at is distinct from OLD.engineer_signed_at then
      raise exception 'This report is signed by the engineers and can no longer be changed.';
    end if;
  elsif NEW.engineer_signed_at is not null then
    -- The engineers are signing now: every one of them, then the number.
    if jsonb_array_length(NEW.engineers) = 0 then
      raise exception 'Add at least one engineer to the report.';
    end if;
    if exists (
      select 1 from jsonb_array_elements(NEW.engineers) e
       where coalesce(e->>'signature', '') not like 'data:image/png;base64,%'
          or nullif(e->>'id', '') is null
    ) then
      raise exception 'Every engineer on the report has to sign.';
    end if;
    if btrim(NEW.work_done) = '' then
      raise exception 'Write what was done before signing.';
    end if;
    NEW.engineers := (
      select jsonb_agg(e || jsonb_build_object('signed_at', now()))
        from jsonb_array_elements(NEW.engineers) e
    );
    NEW.engineer_id := (NEW.engineers->0->>'id')::uuid;
    NEW.engineer_name := coalesce(NEW.engineers->0->>'name', '');
    NEW.engineer_signature := NEW.engineers->0->>'signature';
    NEW.engineer_signed_at := now();
    NEW.number := coalesce(OLD.number, 'SR-' || to_char(now(), 'YYYY') || '-'
                  || lpad(nextval('public.service_report_seq')::text, 4, '0'));
    if NEW.status = 'draft' then
      NEW.status := 'awaiting_customer';
    end if;
  else
    -- Still a draft: no signatures, no customer answer, no link yet.
    if NEW.status <> 'draft' then
      raise exception 'The engineers have to sign the report first.';
    end if;
    if NEW.customer_signature is not null or NEW.sign_token_hash is not null then
      raise exception 'The engineers have to sign the report first.';
    end if;
    NEW.number := OLD.number;
    NEW.engineers := public.report_engineers_unsigned(NEW.engineers);
    NEW.engineer_signature := null;
    NEW.engineer_id := nullif(NEW.engineers->0->>'id', '')::uuid;
    NEW.engineer_name := coalesce(NEW.engineers->0->>'name', '');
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

-- The left_date guard from 2026-12-03 is now part of the main guard; it
-- must not block the head's re-open.
drop trigger if exists service_reports_left_date_guard on public.service_reports;
drop function if exists public.service_report_left_date_guard();

-- Notifications: customer answers go to every engineer on the report (plus the
-- task's assignees and the heads/organizer, as before); a re-open tells the
-- engineers to sign again.
create or replace function public.notify_service_report_answer()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  ttl text;
  msg text;
  eng uuid[];
begin
  select coalesce(array_agg((e->>'id')::uuid), '{}')
    into eng
    from jsonb_array_elements(NEW.engineers) e
   where nullif(e->>'id', '') is not null;

  -- Re-opened by the head.
  if OLD.engineer_signed_at is not null and NEW.engineer_signed_at is null and NEW.status = 'draft' then
    insert into public.notifications (recipient_id, kind, title, body, task_id, report_id)
    select p.id, 'report_reopened', coalesce(NEW.number, ''), coalesce(NEW.info->>'customer', ''), NEW.task_id, NEW.id
      from public.profiles p
     where p.id = any(eng) and p.id is distinct from auth.uid();
    return NEW;
  end if;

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
   where p.id = any(eng)
      or p.id = NEW.engineer_id
      or p.id in (select profile_id from public.task_assignees where task_id = NEW.task_id)
      or p.role in ('head', 'organizer');

  return NEW;
end;
$$;

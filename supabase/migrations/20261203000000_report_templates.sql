-- =============================================================================
-- Report templates: what a service report looks like.
--
-- Three kinds:
--   installation  Kurulum raporu
--   repair        the regular report (Servis raporu)
--   agreement     periodic / yearly maintenance under an agreement, with a
--                 checklist the engineer ticks. One per machine type: a laser
--                 and a zirconia furnace have different things to check, so an
--                 agreement template lists the machine models it is for (an
--                 empty list = the general one).
--
-- Only the head creates and edits templates. A report keeps a copy of its
-- template (service_reports.template), so changing a template later never
-- changes a report that was already written.
--
-- fields: ordered list of what the report asks for.
--   { "id": "work_done", "type": "builtin", "label": "Yapılan işlem" }
--   { "id": "f_x1", "type": "text" | "yesno" | "number" | "choice",
--     "label": "...", "unit": "bar", "options": ["İyi", "Orta"] }
--   Built-in ids map to the report columns: complaint, findings, work_done,
--   result, recommendations. "hidden": true leaves one out (work_done never).
-- checklist: list of labels, e.g. ["Filtreler değiştirildi", ...].
--
-- Purely additive.
-- =============================================================================

create table if not exists public.report_templates (
  id          uuid primary key default gen_random_uuid(),
  kind        text not null check (kind in ('installation', 'repair', 'agreement')),
  name        text not null check (length(btrim(name)) between 1 and 120),
  fields      jsonb not null default '[]'::jsonb,
  checklist   jsonb not null default '[]'::jsonb,
  model_ids   uuid[] not null default '{}',
  position    integer not null default 0,
  created_by  uuid references public.profiles (id) on delete set null default auth.uid(),
  created_at  timestamptz not null default now(),
  updated_by  uuid references public.profiles (id) on delete set null,
  updated_at  timestamptz not null default now(),
  constraint report_templates_size check (
    jsonb_typeof(fields) = 'array' and jsonb_typeof(checklist) = 'array'
    and length(fields::text) <= 30000 and length(checklist::text) <= 20000
  )
);

alter table public.report_templates enable row level security;

drop policy if exists "report_templates read" on public.report_templates;
create policy "report_templates read" on public.report_templates
  for select to authenticated using (true);

drop policy if exists "report_templates head insert" on public.report_templates;
create policy "report_templates head insert" on public.report_templates
  for insert to authenticated with check (public.is_head());

drop policy if exists "report_templates head update" on public.report_templates;
create policy "report_templates head update" on public.report_templates
  for update to authenticated using (public.is_head()) with check (public.is_head());

drop policy if exists "report_templates head delete" on public.report_templates;
create policy "report_templates head delete" on public.report_templates
  for delete to authenticated using (public.is_head());

create or replace function public.report_template_touch()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  NEW.updated_at := now();
  NEW.updated_by := auth.uid();
  return NEW;
end;
$$;

drop trigger if exists report_templates_touch on public.report_templates;
create trigger report_templates_touch
  before update on public.report_templates
  for each row execute function public.report_template_touch();

drop trigger if exists audit_report_templates on public.report_templates;
create trigger audit_report_templates after insert or update or delete on public.report_templates
  for each row execute function public.audit_row();

-- The three starting templates (only when there are none yet).
insert into public.report_templates (kind, name, fields, checklist, position, created_by)
select * from (values
  ('repair', 'Servis Raporu',
   '[{"id":"complaint","type":"builtin","label":"Müşteri şikayeti"},
     {"id":"findings","type":"builtin","label":"Tespit (Teşhis)"},
     {"id":"work_done","type":"builtin","label":"Yapılan işlem (Çözüm)"},
     {"id":"result","type":"builtin","label":"Sonuç"},
     {"id":"recommendations","type":"builtin","label":"Öneriler / notlar"}]'::jsonb,
   '[]'::jsonb, 1, null::uuid),
  ('installation', 'Kurulum Raporu',
   '[{"id":"complaint","type":"builtin","label":"Müşteri şikayeti","hidden":true},
     {"id":"findings","type":"builtin","label":"Tespit","hidden":true},
     {"id":"work_done","type":"builtin","label":"Yapılan kurulum"},
     {"id":"f_delivered","type":"yesno","label":"Cihaz çalışır durumda teslim edildi"},
     {"id":"f_training","type":"yesno","label":"Kullanıcı eğitimi verildi"},
     {"id":"f_trained","type":"text","label":"Eğitim verilen kişiler"},
     {"id":"result","type":"builtin","label":"Sonuç","hidden":true},
     {"id":"recommendations","type":"builtin","label":"Notlar"}]'::jsonb,
   '[]'::jsonb, 2, null::uuid),
  ('agreement', 'Periyodik Bakım Raporu',
   '[{"id":"complaint","type":"builtin","label":"Müşteri şikayeti","hidden":true},
     {"id":"findings","type":"builtin","label":"Tespit"},
     {"id":"work_done","type":"builtin","label":"Yapılan bakım"},
     {"id":"result","type":"builtin","label":"Sonuç"},
     {"id":"recommendations","type":"builtin","label":"Öneriler / notlar"}]'::jsonb,
   '["Genel temizlik yapıldı","Filtreler kontrol edildi","Bağlantılar ve kablolar kontrol edildi","Fonksiyon testi yapıldı","Güvenlik kontrolü yapıldı","Müşteri bilgilendirildi"]'::jsonb,
   3, null::uuid)
) v
where not exists (select 1 from public.report_templates);

-- =============================================================================
-- Reports: remember which template they were made from, plus the answers to
-- the head's own fields.
-- =============================================================================
alter table public.service_reports
  add column if not exists template_id uuid,  -- no FK: deleting a template must not touch locked reports
  add column if not exists template    jsonb not null default '{}'::jsonb,
  add column if not exists answers     jsonb not null default '{}'::jsonb;

alter table public.service_reports drop constraint if exists service_reports_template_size;
alter table public.service_reports add constraint service_reports_template_size check (
  length(template::text) <= 60000 and length(answers::text) <= 30000
);

-- Same guard as before, with the template and answers frozen too.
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
       or NEW.template is distinct from OLD.template
       or NEW.answers is distinct from OLD.answers
       or NEW.template_id is distinct from OLD.template_id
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

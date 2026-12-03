-- Multi-day visits: the day the engineer left. visit_date stays the day they
-- arrived; left_date is null when they left the same day.
alter table public.service_reports add column if not exists left_date date;

alter table public.service_reports drop constraint if exists service_reports_left_date_ok;
alter table public.service_reports add constraint service_reports_left_date_ok
  check (left_date is null or left_date >= visit_date);

-- Freeze it with the rest of the content once the engineer has signed.
create or replace function public.service_report_left_date_guard()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if OLD.engineer_signed_at is not null and NEW.left_date is distinct from OLD.left_date then
    raise exception 'This report is signed by the engineer and can no longer be changed.';
  end if;
  return NEW;
end;
$$;

drop trigger if exists service_reports_left_date_guard on public.service_reports;
create trigger service_reports_left_date_guard
  before update on public.service_reports
  for each row execute function public.service_report_left_date_guard();

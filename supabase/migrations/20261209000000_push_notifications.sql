-- =============================================================================
-- Push notifications (phone notifications for the PWA).
--
-- * push_subscriptions: one row per phone/browser that turned notifications on.
--   Written by the app server (service role) after checking who is signed in;
--   a person can read and remove their own.
-- * notifications.pushed_at: when the row was sent as a push. Existing rows are
--   marked as already pushed so nobody gets a flood of old ones.
-- * After any notification is written, the database pings the app
--   (pg_net, fire-and-forget) at the URL in push_config. The app then claims
--   every unpushed row (claim_push_batch) and sends it. A missed ping (app
--   restarting during a deploy) is picked up by the next one.
-- * New bell notifications: a job assigned to you, parts waiting for approval
--   (head and organizer), and parts approved or sent back (the job's people).
--
-- Additive: new tables, one new column, functions and triggers. Nothing
-- existing is removed or rewritten.
-- =============================================================================

create extension if not exists pg_net;

create table if not exists public.push_subscriptions (
  id          uuid primary key default gen_random_uuid(),
  profile_id  uuid not null references public.profiles (id) on delete cascade,
  endpoint    text not null unique,
  p256dh      text not null,
  auth        text not null,
  lang        text not null default 'tr',
  user_agent  text not null default '',
  created_at  timestamptz not null default now(),
  last_ok_at  timestamptz
);
create index if not exists push_subscriptions_profile_idx on public.push_subscriptions (profile_id);

alter table public.push_subscriptions enable row level security;
drop policy if exists "push own read" on public.push_subscriptions;
create policy "push own read" on public.push_subscriptions
  for select to authenticated using (profile_id = auth.uid());
drop policy if exists "push own delete" on public.push_subscriptions;
create policy "push own delete" on public.push_subscriptions
  for delete to authenticated using (profile_id = auth.uid());

alter table public.notifications add column if not exists pushed_at timestamptz;
update public.notifications set pushed_at = coalesce(pushed_at, now()) where pushed_at is null;

-- Where to ping. One row, set by the server owner; no policies = only the
-- service role and security-definer functions can read it.
create table if not exists public.push_config (
  id      int primary key default 1 check (id = 1),
  url     text not null,
  secret  text not null
);
alter table public.push_config enable row level security;

create or replace function public.ping_push()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  c record;
begin
  select url, secret into c from public.push_config where id = 1;
  if c.url is null then
    return null;
  end if;
  perform net.http_post(
    url := c.url,
    body := '{}'::jsonb,
    headers := jsonb_build_object('content-type', 'application/json', 'x-push-secret', c.secret),
    timeout_milliseconds := 5000
  );
  return null;
exception when others then
  -- Never let a failed ping undo the change that wrote the notification.
  return null;
end;
$$;

drop trigger if exists notifications_push_ping on public.notifications;
create trigger notifications_push_ping
  after insert on public.notifications
  for each statement execute function public.ping_push();

-- The app claims a batch of unsent notifications (each row exactly once, even
-- if two pings arrive together) and sends them.
create or replace function public.claim_push_batch(p_limit int default 50)
returns setof public.notifications
language sql
security definer
set search_path = public
as $$
  update public.notifications n
     set pushed_at = now()
   where n.id in (
     select id from public.notifications
      where pushed_at is null and created_at > now() - interval '1 day'
      order by created_at
      limit p_limit
      for update skip locked
   )
  returning n.*;
$$;
revoke execute on function public.claim_push_batch(int) from public, anon, authenticated;
grant execute on function public.claim_push_batch(int) to service_role;

-- ---------------------------------------------------------------------------
-- New bell notifications
-- ---------------------------------------------------------------------------

-- A job assigned to you (not when you add yourself).
create or replace function public.notify_task_assigned()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  tk record;
begin
  if NEW.profile_id = auth.uid() then
    return null;
  end if;
  select t.id, t.title, t.status, c.name as customer
    into tk
    from public.tasks t left join public.customers c on c.id = t.customer_id
   where t.id = NEW.task_id;
  if tk.id is null or tk.status = 'done' then
    return null;
  end if;
  insert into public.notifications (recipient_id, kind, title, body, task_id)
  values (NEW.profile_id, 'task_assigned', tk.title, coalesce(tk.customer, ''), tk.id);
  return null;
end;
$$;

drop trigger if exists task_assignees_notify on public.task_assignees;
create trigger task_assignees_notify
  after insert on public.task_assignees
  for each row execute function public.notify_task_assigned();

-- Parts waiting for approval (to head and organizer), and the answer (to the
-- job's people).
create or replace function public.notify_task_approval()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  who text;
  cust text;
begin
  if NEW.status is not distinct from OLD.status then
    return null;
  end if;
  select coalesce(p.first_name, p.full_name, '') into who from public.profiles p where p.id = auth.uid();
  select c.name into cust from public.customers c where c.id = NEW.customer_id;

  if NEW.status = 'pending_approval' then
    insert into public.notifications (recipient_id, kind, title, body, task_id)
    select p.id, 'parts_approval', NEW.title, concat_ws(' · ', nullif(cust, ''), nullif(who, '')), NEW.id
      from public.profiles p
     where p.role in ('head', 'organizer') and p.id is distinct from auth.uid();
  elsif OLD.status = 'pending_approval' then
    insert into public.notifications (recipient_id, kind, title, body, task_id)
    select a.profile_id,
           case when NEW.status = 'done' then 'parts_approved' else 'parts_returned' end,
           NEW.title, coalesce(cust, ''), NEW.id
      from public.task_assignees a
     where a.task_id = NEW.id and a.profile_id is distinct from auth.uid();
  end if;
  return null;
end;
$$;

drop trigger if exists tasks_notify_approval on public.tasks;
create trigger tasks_notify_approval
  after update of status on public.tasks
  for each row execute function public.notify_task_approval();

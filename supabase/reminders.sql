-- Phone alerts. Run this once in the Supabase SQL editor, after schema.sql.
-- It is safe to run again. If your planner has another address, change it in `tick` below.

create extension if not exists pg_cron;
create extension if not exists pg_net;

-- One row per phone or browser that asked for alerts.
create table if not exists public.push_subscriptions (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  endpoint text not null check (endpoint like 'https://%' and length(endpoint) < 2000),
  p256dh text not null check (length(p256dh) < 200),
  auth text not null check (length(auth) < 100),
  created_at timestamptz not null default now(),
  primary key (user_id, endpoint)
);
alter table public.push_subscriptions enable row level security;
drop policy if exists "owner only" on public.push_subscriptions;
create policy "owner only" on public.push_subscriptions for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);
revoke all on public.push_subscriptions from anon;
grant select, insert, update, delete on public.push_subscriptions to authenticated;

-- Not reachable from the app: the sender's token and what was already sent.
create schema if not exists planner_private;
revoke all on schema planner_private from public, anon, authenticated;
create table if not exists planner_private.token (
  one boolean primary key default true check (one),
  value text not null default replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '')
);
insert into planner_private.token default values on conflict do nothing;
create table if not exists planner_private.sent (
  user_id uuid not null references auth.users (id) on delete cascade,
  key text not null,
  sent_at timestamptz not null default now(),
  primary key (user_id, key)
);

create or replace function planner_private.check_token(p_token text) returns void
language plpgsql stable set search_path = '' as $$
begin
  if not exists (select 1 from planner_private.token where value = p_token) then
    raise exception 'not allowed' using errcode = '28000';
  end if;
end $$;

-- The three functions below are for the sender and refuse anyone without the token.
create or replace function public.reminder_data(p_token text)
returns table (user_id uuid, docs jsonb, subs jsonb)
language plpgsql security definer set search_path = '' as $$
begin
  perform planner_private.check_token(p_token);
  return query
    select s.user_id,
      coalesce((select jsonb_agg(jsonb_build_object('collection', d.collection, 'id', d.id, 'data', d.data))
        from public.docs d
        where d.user_id = s.user_id
          and (d.collection in ('tasks', 'projects', 'trips', 'settings', 'classes')
            or (d.collection = 'checkout' and d.updated_at > now() - interval '90 days')
            or (d.collection = 'spends' and d.data ->> 'date' > to_char(now() - interval '35 days', 'YYYY-MM-DD')))
          and coalesce(d.data ->> 'done', '') <> 'true' and coalesce(d.data ->> 'status', '') <> 'done'), '[]'),
      jsonb_agg(jsonb_build_object('endpoint', s.endpoint, 'p256dh', s.p256dh, 'auth', s.auth))
    from public.push_subscriptions s
    group by s.user_id;
end $$;

create or replace function public.claim_reminders(p_token text, p_user uuid, p_keys text[]) returns setof text
language plpgsql security definer set search_path = '' as $$
begin
  perform planner_private.check_token(p_token);
  delete from planner_private.sent where sent_at < now() - interval '30 days';
  return query
    insert into planner_private.sent as s (user_id, key) select distinct p_user, k from unnest(p_keys) k
    on conflict do nothing returning s.key;
end $$;

create or replace function public.finish_reminders(p_token text, p_user uuid, p_retry text[], p_gone text[]) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform planner_private.check_token(p_token);
  delete from planner_private.sent s where s.user_id = p_user and s.key = any (p_retry);
  delete from public.push_subscriptions s where s.user_id = p_user and s.endpoint = any (p_gone);
end $$;

revoke execute on function public.reminder_data(text), public.claim_reminders(text, uuid, text[]),
  public.finish_reminders(text, uuid, text[], text[]) from public;
grant execute on function public.reminder_data(text), public.claim_reminders(text, uuid, text[]),
  public.finish_reminders(text, uuid, text[], text[]) to anon;

create or replace function planner_private.tick() returns void
language plpgsql set search_path = '' as $$
begin
  if exists (select 1 from public.push_subscriptions) then
    perform net.http_post(
      url := 'https://planner-nine-ruby.vercel.app/api/send-reminders',
      headers := jsonb_build_object('content-type', 'application/json', 'x-planner-token', (select value from planner_private.token)),
      body := '{}'::jsonb,
      timeout_milliseconds := 20000
    );
  end if;
end $$;

select cron.schedule('planner-reminders', '*/5 * * * *', 'select planner_private.tick()');

-- Hackathons from email, for the Check out page. Run this once, after reminders.sql.
-- It is safe to run again.
alter table public.docs drop constraint if exists docs_collection_check;
alter table public.docs add constraint docs_collection_check
  check (collection in ('tasks', 'projects', 'ideas', 'trips', 'spends', 'diary', 'settings', 'checkout', 'classes', 'plans', 'checks', 'updates'));

-- One key per person. It can only add to that person's Check out page.
create table if not exists planner_private.mail_links (
  user_id uuid primary key references auth.users (id) on delete cascade,
  token text not null unique default replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''),
  last_at timestamptz
);

-- The signed-in person's own key, made on first use, and when mail last came in.
create or replace function public.mail_link() returns table (token text, last_at timestamptz)
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'not allowed' using errcode = '28000'; end if;
  insert into planner_private.mail_links (user_id) values (auth.uid()) on conflict do nothing;
  return query select m.token, m.last_at from planner_private.mail_links m where m.user_id = auth.uid();
end $$;

-- Adds new emails and leaves known ones alone, so a skipped one stays skipped.
create or replace function public.add_checkout(p_token text, p_rows jsonb) returns int
language plpgsql security definer set search_path = '' as $$
declare
  v_user uuid;
  v_added int;
begin
  update planner_private.mail_links m set last_at = now() where m.token = p_token returning m.user_id into v_user;
  if v_user is null then raise exception 'not allowed' using errcode = '28000'; end if;
  insert into public.docs (user_id, collection, id, data)
    select v_user, 'checkout', r ->> 'id', r -> 'data'
    from jsonb_array_elements(p_rows) with ordinality as x (r, n)
    where n <= 50 and length(r::text) < 5000
    on conflict do nothing;
  get diagnostics v_added = row_count;
  delete from public.docs d where d.user_id = v_user and d.collection = 'checkout' and d.updated_at < now() - interval '200 days';
  return v_added;
end $$;

revoke execute on function public.mail_link() from public, anon;
grant execute on function public.mail_link() to authenticated;
revoke execute on function public.add_checkout(text, jsonb) from public, authenticated;
grant execute on function public.add_checkout(text, jsonb) to anon;

-- The timetable and the private calendar link. Run this once, after mail.sql.
-- It is safe to run again.
alter table public.docs drop constraint if exists docs_collection_check;
alter table public.docs add constraint docs_collection_check
  check (collection in ('tasks', 'projects', 'ideas', 'trips', 'spends', 'diary', 'settings', 'checkout', 'classes', 'plans', 'checks', 'updates'));

create table if not exists planner_private.calendar_links (
  user_id uuid primary key references auth.users (id) on delete cascade,
  token text not null unique default replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '')
);

-- The signed-in person's own key. `p_new` replaces it, so the old link stops working.
create or replace function public.calendar_link(p_new boolean default false) returns text
language plpgsql security definer set search_path = '' as $$
declare v_token text;
begin
  if auth.uid() is null then raise exception 'not allowed' using errcode = '28000'; end if;
  if p_new then delete from planner_private.calendar_links c where c.user_id = auth.uid(); end if;
  insert into planner_private.calendar_links (user_id) values (auth.uid()) on conflict do nothing;
  select c.token into v_token from planner_private.calendar_links c where c.user_id = auth.uid();
  return v_token;
end $$;

-- What the link may show: names and dates, without notes or team details.
create or replace function public.calendar_data(p_token text)
returns table (collection text, id text, data jsonb)
language plpgsql stable security definer set search_path = '' as $$
declare v_user uuid;
begin
  select c.user_id into v_user from planner_private.calendar_links c where c.token = p_token;
  if v_user is null then raise exception 'not allowed' using errcode = '28000'; end if;
  return query
    select d.collection, d.id, d.data - array['note', 'notes', 'problem', 'team', 'files', 'checklist', 'units', 'link', 'tags', 'award', 'certificate']
    from public.docs d
    where d.user_id = v_user and d.collection in ('tasks', 'projects', 'trips')
      and coalesce(d.data ->> 'done', '') <> 'true' and coalesce(d.data ->> 'status', '') <> 'done';
end $$;

revoke execute on function public.calendar_link(boolean) from public, anon;
grant execute on function public.calendar_link(boolean) to authenticated;
revoke execute on function public.calendar_data(text) from public, authenticated;
grant execute on function public.calendar_data(text) to anon;

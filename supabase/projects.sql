-- Project plans, checks and updates. Run this once, after calendar.sql.
-- It is safe to run again. They live in `docs`, so its owner-only rule covers them too.
alter table public.docs drop constraint if exists docs_collection_check;
alter table public.docs add constraint docs_collection_check
  check (collection in ('tasks', 'projects', 'ideas', 'trips', 'spends', 'diary', 'settings', 'checkout', 'classes', 'plans', 'checks', 'updates'));

alter table public.docs drop constraint if exists docs_project_parts_check;
alter table public.docs add constraint docs_project_parts_check check (
  collection not in ('plans', 'checks', 'updates')
  or (coalesce(data ->> 'project', '') <> ''
    and (collection <> 'plans' or coalesce(data ->> 'version', '') ~ '^[1-9][0-9]{0,5}$')
    and (collection <> 'checks' or coalesce(data ->> 'state', '') in ('running', 'done', 'failed')))
);

-- Each version number is used once, and only one check runs at a time for a project.
create unique index if not exists docs_plan_version on public.docs (user_id, (data ->> 'project'), (data ->> 'version'))
  where collection = 'plans';
create unique index if not exists docs_running_check on public.docs (user_id, (data ->> 'project'))
  where collection = 'checks' and data ->> 'state' = 'running';

-- A saved plan never changes: a change is a new version. Saving the same text again is allowed,
-- so restoring a backup works. Plans can go only when their project or the whole account is gone.
create or replace function public.docs_keep_plans() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'UPDATE' then
    if (new.user_id, new.collection, new.id, new.data) is distinct from (old.user_id, old.collection, old.id, old.data) then
      raise exception 'a saved plan cannot change' using errcode = '23514';
    end if;
    return new;
  end if;
  if exists (select 1 from auth.users u where u.id = old.user_id)
    and exists (select 1 from public.docs d where d.user_id = old.user_id and d.collection = 'projects' and d.id = old.data ->> 'project') then
    raise exception 'a saved plan cannot be deleted' using errcode = '23514';
  end if;
  return old;
end $$;
revoke execute on function public.docs_keep_plans() from public, anon, authenticated;

drop trigger if exists docs_keep_plans on public.docs;
create trigger docs_keep_plans before update or delete on public.docs
  for each row when (old.collection = 'plans') execute function public.docs_keep_plans();

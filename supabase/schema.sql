-- Run this once in the Supabase SQL editor.
-- Every planner item is one JSON document that only its owner can read or change.

create sequence if not exists public.docs_rev;

create table if not exists public.docs (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  collection text not null check (collection in ('tasks', 'projects', 'ideas', 'trips', 'spends', 'diary', 'settings', 'checkout', 'classes', 'plans', 'checks', 'updates')),
  id text not null check (length(id) between 1 and 100),
  data jsonb not null check (jsonb_typeof(data) = 'object'),
  rev bigint not null default 0,
  updated_at timestamptz not null default now(),
  primary key (user_id, collection, id)
);

-- `rev` lets the app ignore updates that arrive out of order.
create or replace function public.docs_stamp() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  new.rev := nextval('public.docs_rev');
  new.updated_at := now();
  return new;
end $$;
revoke execute on function public.docs_stamp() from public;

drop trigger if exists docs_stamp on public.docs;
create trigger docs_stamp before insert or update on public.docs
  for each row execute function public.docs_stamp();

alter table public.docs enable row level security;

drop policy if exists "owner only" on public.docs;
create policy "owner only" on public.docs for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

revoke all on public.docs from anon;
grant select, insert, update, delete on public.docs to authenticated;

-- Changes only the given fields, so two devices do not overwrite each other.
create or replace function public.patch_doc(p_collection text, p_id text, p_fields jsonb)
returns table (collection text, id text, data jsonb, rev bigint)
language sql security invoker set search_path = '' as $$
  update public.docs d
  set data = d.data || p_fields
  where d.user_id = (select auth.uid()) and d.collection = p_collection and d.id = p_id
  returning d.collection, d.id, d.data, d.rev;
$$;
revoke execute on function public.patch_doc(text, text, jsonb) from public, anon;
grant execute on function public.patch_doc(text, text, jsonb) to authenticated;

-- Live updates between your phone and laptop.
do $$
begin
  if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'docs') then
    alter publication supabase_realtime add table public.docs;
  end if;
end $$;

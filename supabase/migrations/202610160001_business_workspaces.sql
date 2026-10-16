-- Run in the Supabase SQL editor after review. No paid access is stored in user metadata.
create table public.business_workspaces (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null unique references auth.users(id) on delete cascade,
  name text not null check (char_length(name) between 2 and 100),
  use_case text not null default 'hospitality' check (use_case in ('hospitality','retail','healthcare','community','education','workplace')),
  created_at timestamptz not null default now()
);
alter table public.business_workspaces enable row level security;
grant select, insert, update on public.business_workspaces to authenticated;
revoke all on public.business_workspaces from anon;
create policy workspace_select on public.business_workspaces for select to authenticated using (owner_id = (select auth.uid()));
create policy workspace_insert on public.business_workspaces for insert to authenticated with check (owner_id = (select auth.uid()));
create policy workspace_update on public.business_workspaces for update to authenticated using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));

create table public.business_daily_usage (
  workspace_id uuid not null references public.business_workspaces(id) on delete cascade,
  day date not null default current_date,
  turns integer not null default 0 check (turns >= 0),
  primary key (workspace_id, day)
);
alter table public.business_daily_usage enable row level security;
revoke all on public.business_daily_usage from anon, authenticated;
grant all on public.business_workspaces, public.business_daily_usage to service_role;

-- Invoker function; only the backend service role may reserve paid API usage.
create function public.reserve_business_turn(workspace uuid, turn_limit integer) returns integer
language plpgsql security invoker set search_path = '' as $$
declare consumed integer;
begin
  if turn_limit < 1 then raise exception 'Business usage is unavailable'; end if;
  insert into public.business_daily_usage(workspace_id, day, turns) values (workspace, current_date, 1)
  on conflict (workspace_id, day) do update set turns = public.business_daily_usage.turns + 1
    where public.business_daily_usage.turns < turn_limit
  returning turns into consumed;
  if consumed is null then raise exception 'Daily service limit reached'; end if;
  return consumed;
end;
$$;
revoke all on function public.reserve_business_turn(uuid, integer) from public, anon, authenticated;
grant execute on function public.reserve_business_turn(uuid, integer) to service_role;

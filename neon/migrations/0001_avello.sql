-- Speakira Neon Postgres schema. Apply with `npm run db:migrate` after setting DATABASE_URL.
create table if not exists public.avello_users (
 id uuid primary key default gen_random_uuid(),
 email text not null unique check (email = lower(email)),
 password_hash text not null,
 email_verified_at timestamptz,
 created_at timestamptz not null default now()
);
create table if not exists public.avello_sessions (
 id uuid primary key default gen_random_uuid(), user_id uuid not null references public.avello_users(id) on delete cascade,
 access_hash text not null unique, refresh_hash text not null unique,
 access_expires_at timestamptz not null, refresh_expires_at timestamptz not null,
 revoked_at timestamptz, created_at timestamptz not null default now()
);
create index if not exists avello_sessions_refresh_idx on public.avello_sessions(refresh_hash) where revoked_at is null;
create table if not exists public.business_workspaces (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null unique references public.avello_users(id) on delete cascade,
  name text not null check (char_length(name) between 2 and 100),
  use_case text not null default 'hospitality' check (use_case in ('hospitality','retail','healthcare','community','education','workplace')),
  created_at timestamptz not null default now()
);
create table if not exists public.business_daily_usage (
  workspace_id uuid not null references public.business_workspaces(id) on delete cascade,
  day date not null default current_date,
  turns integer not null default 0 check (turns >= 0),
  primary key (workspace_id, day)
);

-- reviewed SQL into it, run advisors/local tests, then deploy only with approval.
create table if not exists public.billing_accounts (
 id uuid primary key default gen_random_uuid(), owner_id uuid not null references public.avello_users(id),
 kind text not null check(kind in ('consumer','business')), name text not null,
 country text check(country ~ '^[A-Z]{2}$'), industry text, billing_email text,
 created_at timestamptz not null default now(), unique(owner_id,kind)
);
create table if not exists public.billing_members (
 account_id uuid references public.billing_accounts(id) on delete cascade, user_id uuid references public.avello_users(id) on delete cascade,
 role text not null check(role in ('owner','admin','staff','viewer')), revoked_at timestamptz,
 primary key(account_id,user_id)
);
create table if not exists public.billing_subscriptions (
 account_id uuid primary key references public.billing_accounts(id) on delete cascade,
 plan text not null check(plan in ('free','plus','pro','max','business_starter','business_growth','business_scale')),
 channel text not null check(channel in ('free','apple','google','stripe')), external_id text unique,
 customer_id text, product text, status text not null check(status in ('active','trialing','grace','past_due','canceled','unpaid','incomplete','incomplete_expired','paused','revoked','expired')),
 period_start timestamptz not null, period_end timestamptz not null check(period_end>period_start),
 billing_hold boolean not null default false, cancel_at_end boolean not null default false, environment text not null check(environment in ('sandbox','production')),
 verified_at timestamptz not null, source_at timestamptz not null
);
create table if not exists public.billing_events (provider text not null, event_id text not null, received_at timestamptz not null default now(), primary key(provider,event_id));
create table if not exists public.billing_usage (
 account_id uuid references public.billing_accounts(id) on delete cascade, period_start timestamptz not null,
 used_seconds integer not null default 0 check(used_seconds>=0), reserved_seconds integer not null default 0 check(reserved_seconds>=0), primary key(account_id,period_start)
);
create table if not exists public.billing_usage_ledger (
 account_id uuid references public.billing_accounts(id) on delete cascade, request_id uuid not null,
 period_start timestamptz not null, reserved_seconds integer not null check(reserved_seconds between 1 and 60),
 customer_seconds integer not null default 0 check(customer_seconds>=0), provider_seconds numeric,
 status text not null check(status in ('reserved','completed','failed')), created_at timestamptz not null default now(), settled_at timestamptz,
 primary key(account_id,request_id)
);
create table if not exists public.billing_invitations (
 id uuid primary key default gen_random_uuid(),account_id uuid not null references public.billing_accounts(id) on delete cascade,
 email text not null, role text not null check(role in ('admin','staff','viewer')), token_hash text not null unique,
 expires_at timestamptz not null, accepted_at timestamptz, unique(account_id,email)
);
create table if not exists public.billing_locations (
 id uuid primary key default gen_random_uuid(), account_id uuid not null references public.billing_accounts(id) on delete cascade,
 name text not null check(char_length(name) between 2 and 100)
);
create table if not exists public.billing_checkouts (
 account_id uuid primary key references public.billing_accounts(id) on delete cascade, request_id uuid not null,
 session_id text, expires_at timestamptz not null default now()+interval '24 hours'
);
-- No client can mutate billing state, quotas, invitations or verification records.
create or replace function public.billing_create_account(actor uuid,account_kind text,account_name text,account_country text,account_industry text,contact_email text) returns uuid
language plpgsql security invoker set search_path='' as $$
declare account uuid;begin
 insert into public.billing_accounts(owner_id,kind,name,country,industry,billing_email) values(actor,account_kind,account_name,account_country,account_industry,contact_email)
 on conflict(owner_id,kind) do nothing returning id into account;
 if account is null then select id into account from public.billing_accounts where owner_id=actor and kind=account_kind; end if;
 insert into public.billing_members(account_id,user_id,role) values(account,actor,'owner') on conflict do nothing;
 return account;
end $$;
create or replace function public.billing_reserve_usage(account uuid,request uuid,window_start timestamptz,seconds integer,quota integer) returns boolean
language plpgsql security invoker set search_path='' as $$
declare used integer; pending integer;begin
 perform 1 from public.billing_accounts where id=account for update;
 if not found or seconds<1 or seconds>60 or quota<1 then raise exception 'Invalid usage reservation'; end if;
 if exists(select 1 from public.billing_usage_ledger where account_id=account and request_id=request) then return false;end if;
 if (select count(*) from public.billing_usage_ledger where account_id=account and created_at>now()-interval '1 hour')>=300 then raise exception 'Request rate exceeded';end if;
 insert into public.billing_usage(account_id,period_start) values(account,window_start) on conflict do nothing;
 select used_seconds,reserved_seconds into used,pending from public.billing_usage where account_id=account and period_start=window_start;
 if used+pending+seconds>quota then raise exception 'Interpretation allowance reached';end if;
 update public.billing_usage set reserved_seconds=reserved_seconds+seconds where account_id=account and period_start=window_start;
 insert into public.billing_usage_ledger(account_id,request_id,period_start,reserved_seconds,status) values(account,request,window_start,seconds,'reserved');
 return true;
end $$;
create or replace function public.billing_settle_usage(account uuid,request uuid,consumed integer,provider_duration numeric,succeeded boolean) returns void
language plpgsql security invoker set search_path='' as $$
declare entry public.billing_usage_ledger;begin
 perform 1 from public.billing_accounts where id=account for update;
 select * into entry from public.billing_usage_ledger where account_id=account and request_id=request;
 if entry.status is distinct from 'reserved' then return;end if;
 if consumed<0 or consumed>entry.reserved_seconds or provider_duration<0 then raise exception 'Invalid usage settlement';end if;
 update public.billing_usage set reserved_seconds=reserved_seconds-entry.reserved_seconds,used_seconds=used_seconds+case when succeeded then consumed else 0 end where account_id=account and period_start=entry.period_start;
 update public.billing_usage_ledger set status=case when succeeded then 'completed' else 'failed' end,customer_seconds=case when succeeded then consumed else 0 end,provider_seconds=provider_duration,settled_at=now() where account_id=account and request_id=request;
end $$;
create or replace function public.billing_save_subscription(account uuid,provider text,event text,snapshot jsonb) returns boolean
language plpgsql security invoker set search_path='' as $$
declare stamp timestamptz;begin
 perform 1 from public.billing_accounts where id=account for update;
 if not found then raise exception 'Account not found';end if;
 insert into public.billing_events(provider,event_id) values(provider,event) on conflict do nothing;
 if not found then return false;end if;
 stamp=(snapshot->>'source_at')::timestamptz;
 insert into public.billing_subscriptions(account_id,plan,channel,external_id,customer_id,product,status,period_start,period_end,cancel_at_end,environment,verified_at,source_at)
 values(account,snapshot->>'plan',snapshot->>'channel',snapshot->>'external_id',snapshot->>'customer_id',snapshot->>'product',snapshot->>'status',(snapshot->>'period_start')::timestamptz,(snapshot->>'period_end')::timestamptz,coalesce((snapshot->>'cancel_at_end')::boolean,false),snapshot->>'environment',now(),stamp)
 on conflict(account_id) do update set plan=excluded.plan,channel=excluded.channel,external_id=excluded.external_id,customer_id=excluded.customer_id,product=excluded.product,status=excluded.status,period_start=excluded.period_start,period_end=excluded.period_end,cancel_at_end=excluded.cancel_at_end,environment=excluded.environment,verified_at=excluded.verified_at,source_at=excluded.source_at where public.billing_subscriptions.source_at<=excluded.source_at;
 return true;
end $$;
create or replace function public.billing_invite(account uuid,actor uuid,invite_email text,invite_role text,hashed_token text,seat_limit integer) returns uuid
language plpgsql security invoker set search_path='' as $$
declare identifier uuid;begin
 perform 1 from public.billing_accounts where id=account for update;
 if not exists(select 1 from public.billing_members where account_id=account and user_id=actor and revoked_at is null and role in ('owner','admin')) then raise exception 'Not authorized';end if;
 if (select count(*) from public.billing_members where account_id=account and revoked_at is null)+(select count(*) from public.billing_invitations where account_id=account and accepted_at is null and expires_at>now())>=seat_limit then raise exception 'Staff seat limit reached';end if;
 insert into public.billing_invitations(account_id,email,role,token_hash,expires_at) values(account,lower(invite_email),invite_role,hashed_token,now()+interval '7 days') returning id into identifier;
 return identifier;
end $$;
create or replace function public.billing_accept_invite(actor uuid,actor_email text,hashed_token text,seat_limit integer) returns uuid
language plpgsql security invoker set search_path='' as $$
declare invite public.billing_invitations;begin
 select * into invite from public.billing_invitations where token_hash=hashed_token;
 if invite.id is null or invite.accepted_at is not null or invite.expires_at<=now() or invite.email<>lower(actor_email) then raise exception 'Invitation unavailable';end if;
 perform 1 from public.billing_accounts where id=invite.account_id for update;
 select * into invite from public.billing_invitations where token_hash=hashed_token for update;
 if invite.accepted_at is not null then raise exception 'Invitation already accepted';end if;
 if (select count(*) from public.billing_members where account_id=invite.account_id and revoked_at is null)>=seat_limit then raise exception 'Staff seat limit reached';end if;
 insert into public.billing_members(account_id,user_id,role) values(invite.account_id,actor,invite.role) on conflict(account_id,user_id) do update set role=excluded.role,revoked_at=null;
 update public.billing_invitations set accepted_at=now() where id=invite.id;
 return invite.account_id;
end $$;
create or replace function public.billing_add_location(account uuid,actor uuid,location_name text,location_limit integer) returns uuid
language plpgsql security invoker set search_path='' as $$
declare identifier uuid;begin
 perform 1 from public.billing_accounts where id=account for update;
 if not exists(select 1 from public.billing_members where account_id=account and user_id=actor and revoked_at is null and role in ('owner','admin')) then raise exception 'Not authorized';end if;
 if (select count(*) from public.billing_locations where account_id=account)>=location_limit then raise exception 'Location limit reached';end if;
 insert into public.billing_locations(account_id,name) values(account,location_name) returning id into identifier;return identifier;
end $$;
create or replace function public.billing_claim_checkout(account uuid,request uuid) returns boolean
language plpgsql security invoker set search_path='' as $$
declare existing public.billing_checkouts;begin
 perform 1 from public.billing_accounts where id=account for update;
 if not found then raise exception 'Account not found';end if;
 select * into existing from public.billing_checkouts where account_id=account;
 if existing.account_id is not null and existing.expires_at>now() then return existing.request_id=request;end if;
 insert into public.billing_checkouts(account_id,request_id,expires_at) values(account,request,now()+interval '24 hours')
 on conflict(account_id) do update set request_id=excluded.request_id,session_id=null,expires_at=excluded.expires_at;
 return true;
end $$;

create or replace function public.reserve_business_turn(workspace uuid, turn_limit integer) returns integer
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

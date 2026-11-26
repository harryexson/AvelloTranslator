-- REVIEW ONLY. Additive; depends on avello_monetization.sql (billing_accounts, billing_usage). Not applied anywhere.
-- Session-level usage: atomic reservation in chunks, lease expiry, server-clock metering, idempotent finish.
-- Draws from the SAME billing_usage pool as the existing per-turn path (billing_reserve_usage), so both stay consistent.
-- Consumption is measured with the database clock. Clients never report how many seconds were used.
create table public.usage_sessions (
 id uuid primary key default gen_random_uuid(),
 account_id uuid not null references public.billing_accounts(id) on delete cascade,
 request_id uuid not null,
 actor_id text not null,
 module text not null check (module in ('face_to_face','phone_voip','meetings','video')),
 period_start timestamptz not null,
 status text not null default 'active' check (status in ('active','completed','provider_failed','expired','quota_exhausted')),
 reserved_seconds integer not null check (reserved_seconds >= 1),
 consumed_seconds integer not null default 0 check (consumed_seconds >= 0 and consumed_seconds <= reserved_seconds),
 provider_seconds numeric check (provider_seconds is null or provider_seconds >= 0),
 started_at timestamptz not null default now(),
 last_heartbeat_at timestamptz not null default now(),
 expires_at timestamptz not null,
 ended_at timestamptz,
 unique (account_id, request_id)
);
create index usage_sessions_active on public.usage_sessions (account_id) where status = 'active';
alter table public.usage_sessions enable row level security;
revoke all on public.usage_sessions from public, anon, authenticated;
grant all on public.usage_sessions to service_role;

-- Internal: settle one session. Caller must hold the billing_accounts row lock and the session must be 'active'.
create function public.usage_session_settle(session_id uuid, outcome text, upto timestamptz, provider_duration numeric default null) returns void
language plpgsql security invoker set search_path='' as $$
declare s public.usage_sessions; charge integer;
begin
 select * into s from public.usage_sessions where id = session_id and status = 'active' for update;
 if s.id is null then return; end if;
 charge := case when outcome = 'provider_failed' then 0
   else least(s.reserved_seconds, greatest(0, ceil(extract(epoch from (upto - s.started_at)))::integer)) end;
 update public.billing_usage set reserved_seconds = reserved_seconds - s.reserved_seconds, used_seconds = used_seconds + charge
  where account_id = s.account_id and period_start = s.period_start;
 update public.usage_sessions set status = outcome, consumed_seconds = charge, provider_seconds = provider_duration, ended_at = now() where id = s.id;
end $$;

create function public.usage_session_start(account uuid, request uuid, actor_id text, module_name text, window_start timestamptz,
  quota integer, chunk integer, max_concurrent integer, lease_seconds integer) returns uuid
language plpgsql security invoker set search_path='' as $$
declare existing uuid; used integer; pending integer; sid uuid; s record;
begin
 perform 1 from public.billing_accounts where id = account for update;
 if not found or chunk < 1 or chunk > 3600 or quota < 1 or max_concurrent < 1 or lease_seconds < 5 or lease_seconds > 600 then raise exception 'Invalid usage session'; end if;
 select id into existing from public.usage_sessions where account_id = account and request_id = request;
 if existing is not null then return existing; end if;                       -- idempotent replay
 for s in select id, last_heartbeat_at from public.usage_sessions where account_id = account and status = 'active' and expires_at <= now() loop
  perform public.usage_session_settle(s.id, 'expired', s.last_heartbeat_at);  -- lost heartbeats: charge only up to the last one
 end loop;
 if (select count(*) from public.usage_sessions where account_id = account and started_at > now() - interval '1 hour') >= 120 then raise exception 'Request rate exceeded'; end if;
 if (select count(*) from public.usage_sessions where account_id = account and status = 'active') >= max_concurrent then raise exception 'Concurrent session limit reached'; end if;
 insert into public.billing_usage(account_id, period_start) values (account, window_start) on conflict do nothing;
 select used_seconds, reserved_seconds into used, pending from public.billing_usage where account_id = account and period_start = window_start;
 if used + pending + chunk > quota then raise exception 'Interpretation allowance reached'; end if;
 update public.billing_usage set reserved_seconds = reserved_seconds + chunk where account_id = account and period_start = window_start;
 insert into public.usage_sessions(account_id, request_id, actor_id, module, period_start, reserved_seconds, expires_at)
  values (account, request, actor_id, module_name, window_start, chunk, now() + make_interval(secs => lease_seconds)) returning id into sid;
 return sid;
end $$;

create function public.usage_session_heartbeat(account uuid, session_id uuid, extend integer, quota integer, lease_seconds integer) returns jsonb
language plpgsql security invoker set search_path='' as $$
declare s public.usage_sessions; raw integer; used integer; pending integer; granted integer := 0;
begin
 perform 1 from public.billing_accounts where id = account for update;
 if not found or extend < 1 or extend > 3600 or quota < 1 or lease_seconds < 5 or lease_seconds > 600 then raise exception 'Invalid usage session'; end if;
 select * into s from public.usage_sessions where id = session_id and account_id = account for update;
 if s.id is null then raise exception 'Session not found'; end if;
 if s.status = 'active' and s.expires_at <= now() then
  perform public.usage_session_settle(s.id, 'expired', s.last_heartbeat_at);
  select * into s from public.usage_sessions where id = session_id;
 end if;
 if s.status <> 'active' then return jsonb_build_object('status', s.status, 'reserved', s.reserved_seconds, 'consumed', s.consumed_seconds); end if;
 raw := ceil(extract(epoch from (now() - s.started_at)))::integer;
 if s.reserved_seconds - raw <= extend then                                   -- running low: try to reserve another chunk
  select used_seconds, reserved_seconds into used, pending from public.billing_usage where account_id = account and period_start = s.period_start;
  granted := least(extend, greatest(quota - used - pending, 0));
  if granted > 0 then
   update public.billing_usage set reserved_seconds = reserved_seconds + granted where account_id = account and period_start = s.period_start;
   update public.usage_sessions set reserved_seconds = reserved_seconds + granted where id = s.id returning * into s;
  end if;
 end if;
 if raw >= s.reserved_seconds then                                           -- reservation fully used and nothing more available
  perform public.usage_session_settle(s.id, 'quota_exhausted', now());
  select * into s from public.usage_sessions where id = session_id;
  return jsonb_build_object('status', s.status, 'reserved', s.reserved_seconds, 'consumed', s.consumed_seconds);
 end if;
 update public.usage_sessions set consumed_seconds = least(raw, reserved_seconds), last_heartbeat_at = now(), expires_at = now() + make_interval(secs => lease_seconds) where id = s.id returning * into s;
 return jsonb_build_object('status', s.status, 'reserved', s.reserved_seconds, 'consumed', s.consumed_seconds);
end $$;

create function public.usage_session_finish(account uuid, session_id uuid, outcome text, provider_duration numeric default null) returns jsonb
language plpgsql security invoker set search_path='' as $$
declare s public.usage_sessions;
begin
 perform 1 from public.billing_accounts where id = account for update;
 if not found or outcome not in ('completed','provider_failed') or provider_duration < 0 then raise exception 'Invalid usage session'; end if;
 select * into s from public.usage_sessions where id = session_id and account_id = account for update;
 if s.id is null then raise exception 'Session not found'; end if;
 if s.status = 'active' then
  if s.expires_at <= now() then perform public.usage_session_settle(s.id, 'expired', s.last_heartbeat_at, provider_duration);
  else perform public.usage_session_settle(s.id, outcome, now(), provider_duration); end if;
  select * into s from public.usage_sessions where id = session_id;
 end if;                                                                       -- already finished: idempotent
 return jsonb_build_object('status', s.status, 'reserved', s.reserved_seconds, 'consumed', s.consumed_seconds);
end $$;

create function public.usage_active_sessions(account uuid) returns integer
language sql stable security invoker set search_path='' as $$
 select count(*)::integer from public.usage_sessions where account_id = account and status = 'active' and expires_at > now();
$$;

revoke all on function public.usage_session_settle(uuid,text,timestamptz,numeric), public.usage_session_start(uuid,uuid,text,text,timestamptz,integer,integer,integer,integer),
 public.usage_session_heartbeat(uuid,uuid,integer,integer,integer), public.usage_session_finish(uuid,uuid,text,numeric), public.usage_active_sessions(uuid) from public, anon, authenticated;
-- settle is internal (called by the functions below, which run as the invoker), so the backend role needs execute; no end-user role does.
grant execute on function public.usage_session_settle(uuid,text,timestamptz,numeric), public.usage_session_start(uuid,uuid,text,text,timestamptz,integer,integer,integer,integer),
 public.usage_session_heartbeat(uuid,uuid,integer,integer,integer), public.usage_session_finish(uuid,uuid,text,numeric), public.usage_active_sessions(uuid) to service_role;

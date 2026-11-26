-- REVIEW ONLY. Additive; new tables only. Not applied to any hosted database.
-- RLS enabled with no policies: service-role (backend) access only. Application code is the primary enforcer;
-- constraints below are a database-level floor so a direct data edit cannot silently activate a module.
create table public.module_config (
 module text primary key check (module in ('face_to_face','phone_voip','meetings','video')),
 stage text not null default 'DISABLED' check (stage in ('DISABLED','DEVELOPMENT','INTERNAL_TESTING','BETA','RELEASE_CANDIDATE','PRODUCTION','SUSPENDED')),
 suspended_from text check (suspended_from is null or suspended_from in ('DISABLED','DEVELOPMENT','INTERNAL_TESTING','BETA','RELEASE_CANDIDATE','PRODUCTION')),
 kill_switch boolean not null default false,
 rollout_percent integer not null default 0 check (rollout_percent between 0 and 100),
 testers text[] not null default '{}',
 platforms text[] not null default '{}' check (platforms <@ array['android','ios','windows','macos','web']),
 min_client_version jsonb not null default '{}'::jsonb check (jsonb_typeof(min_client_version)='object'),
 countries text[] not null default '{}',
 gates jsonb not null default '{}'::jsonb check (jsonb_typeof(gates)='object'),
 approved_by text,
 updated_at timestamptz not null default now(),
 -- Production requires an approver and a rollout; the 10-gate completeness rule is enforced in application code
 -- (evaluateModule re-checks it on every request) because it needs the gate list.
 check (stage <> 'PRODUCTION' or (approved_by is not null and rollout_percent > 0))
);
create table public.module_config_history (
 id bigint generated always as identity primary key,
 module text not null,
 snapshot jsonb not null,          -- full prior row, so any change can be rolled back
 changed_by text,
 changed_at timestamptz not null default now()
);
create function public.module_config_log() returns trigger language plpgsql as $$
begin
 if tg_op = 'UPDATE' then
  insert into public.module_config_history(module, snapshot, changed_by) values (old.module, to_jsonb(old), current_setting('app.admin_id', true));
 end if;
 new.updated_at := now();
 return new;
end $$;
create trigger module_config_log before update on public.module_config for each row execute function public.module_config_log();
create function public.release_append_only() returns trigger language plpgsql as $$
begin raise exception '% is append-only', tg_table_name; end $$;
create trigger module_config_history_immutable before update or delete on public.module_config_history for each row execute function public.release_append_only();
-- Release approvals: one row per recorded decision, tied to evidence.
create table public.module_release_approvals (
 id bigint generated always as identity primary key,
 module text not null references public.module_config(module),
 to_stage text not null,
 approved_by text not null,
 gate_snapshot jsonb not null,
 note text,
 approved_at timestamptz not null default now()
);
create trigger module_release_approvals_immutable before update or delete on public.module_release_approvals for each row execute function public.release_append_only();
insert into public.module_config(module) values ('face_to_face'),('phone_voip'),('meetings'),('video');
alter table public.module_config enable row level security;
alter table public.module_config_history enable row level security;
alter table public.module_release_approvals enable row level security;
revoke all on public.module_config, public.module_config_history, public.module_release_approvals from anon, authenticated;
grant all on public.module_config, public.module_config_history, public.module_release_approvals to service_role;

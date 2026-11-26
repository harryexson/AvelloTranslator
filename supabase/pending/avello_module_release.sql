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
-- Admin apply: overwrite all mutable columns of one module from a validated config object (camelCase JSON the
-- application produced via release/modules.mjs). Sets app.admin_id so the history trigger records who changed it.
create function public.module_admin_apply(p_module text, p jsonb, p_admin text) returns jsonb
language plpgsql security invoker set search_path='' as $$
declare r public.module_config;
begin
 if p_admin is null or p_admin = '' then raise exception 'An administrator identity is required'; end if;
 perform set_config('app.admin_id', p_admin, true);
 update public.module_config set
  stage = p->>'stage',
  suspended_from = nullif(p->>'suspendedFrom', ''),
  kill_switch = coalesce((p->>'killSwitch')::boolean, false),
  rollout_percent = coalesce((p->>'rolloutPercent')::integer, 0),
  testers = coalesce((select array(select jsonb_array_elements_text(p->'testers'))), '{}'),
  platforms = coalesce((select array(select jsonb_array_elements_text(p->'platforms'))), '{}'),
  min_client_version = coalesce(p->'minClientVersion', '{}'::jsonb),
  countries = coalesce((select array(select jsonb_array_elements_text(p->'countries'))), '{}'),
  gates = coalesce(p->'gates', '{}'::jsonb),
  approved_by = nullif(p->>'approvedBy', '')

  where module = p_module returning * into r;
 if r.module is null then raise exception 'Unknown module'; end if;
 return to_jsonb(r);
end $$;

create function public.module_record_approval(p_module text, p_to_stage text, p_admin text, p_gates jsonb, p_note text) returns bigint
language plpgsql security invoker set search_path='' as $$
declare new_id bigint;
begin
 insert into public.module_release_approvals(module, to_stage, approved_by, gate_snapshot, note)
  values (p_module, p_to_stage, p_admin, coalesce(p_gates, '{}'::jsonb), p_note) returning id into new_id;
 return new_id;
end $$;

alter table public.module_config enable row level security;
alter table public.module_config_history enable row level security;
alter table public.module_release_approvals enable row level security;
revoke all on public.module_config, public.module_config_history, public.module_release_approvals from anon, authenticated;
revoke all on function public.module_admin_apply(text,jsonb,text), public.module_record_approval(text,text,text,jsonb,text) from public, anon, authenticated;
grant execute on function public.module_admin_apply(text,jsonb,text), public.module_record_approval(text,text,text,jsonb,text) to service_role;
grant all on public.module_config, public.module_config_history, public.module_release_approvals to service_role;

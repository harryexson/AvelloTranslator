-- No roles or language pairs are enabled by this migration. Apply to a test branch first.
create table if not exists public.avello_platform_roles (
 user_id uuid not null references public.avello_users(id),
 role text not null check(role in ('platform_admin','release_manager','auditor')),
 revoked_at timestamptz, primary key(user_id,role)
);
create table if not exists public.avello_module_policies (
 module_id text primary key check(module_id in ('face-to-face','calling','conferences','live-video')),
 version integer not null default 1 check(version>0),
 document jsonb not null check(jsonb_typeof(document)='object'),
 updated_at timestamptz not null default now()
);
insert into public.avello_module_policies(module_id,document)
select id, '{"stage":"DISABLED","emergencyStop":false,"rolloutPercent":0,"countries":[],"plans":[],"testers":[],"pairs":[],"capabilities":{"microphone":true,"camera":false,"captions":true,"screenShare":false,"recording":false},"limits":{"participants":2,"durationSeconds":1800,"concurrentSessions":1}}'::jsonb
from unnest(array['face-to-face','calling','conferences','live-video']) id on conflict do nothing;
create table if not exists public.avello_release_evidence (
 module_id text not null references public.avello_module_policies(module_id),
 document_hash text not null,
 gate text not null check(gate in ('architecture','functional','security','performance','platform','operations','live_acceptance')),
 approved_by uuid not null references public.avello_users(id),
 evidence_uri text not null check(evidence_uri like 'https://%'),
 expires_at timestamptz not null,
 primary key(module_id,document_hash,gate)
);
create table if not exists public.avello_control_audit (
 sequence bigint generated always as identity primary key,
 module_id text not null references public.avello_module_policies(module_id),
 version integer not null,
 actor_id uuid not null references public.avello_users(id),
 reason text not null,
 document jsonb not null,
 created_at timestamptz not null default now(),
 previous_hash text not null,
 entry_hash text not null,
 unique(module_id,version)
);
create or replace function public.avello_audit_immutable() returns trigger language plpgsql as $$
begin raise exception 'Control audit is append-only'; end $$;
drop trigger if exists avello_audit_immutable on public.avello_control_audit;
create trigger avello_audit_immutable before update or delete on public.avello_control_audit for each row execute function public.avello_audit_immutable();

-- A locked policy row serializes edits. Optimistic versions prevent lost dashboard updates.
create or replace function public.avello_update_module(actor uuid, module text, expected_version integer, policy jsonb, change_reason text)
returns integer language plpgsql as $$
declare current_version integer; previous text; fingerprint text; evidence_count integer;
begin
 if not exists(select 1 from public.avello_platform_roles where user_id=actor and role='platform_admin' and revoked_at is null) then raise exception 'Platform administrator required'; end if;
 if length(trim(change_reason)) not between 8 and 500 then raise exception 'Explain this change'; end if;
 if jsonb_typeof(policy) <> 'object' or policy->>'stage' is null or policy->>'stage' not in ('DISABLED','DEVELOPMENT','INTERNAL_TESTING','BETA','RELEASE_CANDIDATE','PRODUCTION') then raise exception 'Invalid release stage'; end if;
 select version into current_version from public.avello_module_policies where module_id=module for update;
 if current_version is null then raise exception 'Unknown module'; end if;
 if current_version <> expected_version then raise exception 'Policy version conflict'; end if;
 fingerprint := encode(sha256(convert_to(policy::text,'UTF8')),'hex');
 if policy->>'stage'='PRODUCTION' then
  if not exists(select 1 from public.avello_platform_roles where user_id=actor and role='release_manager' and revoked_at is null) then raise exception 'Release manager required'; end if;
  select count(*) into evidence_count from public.avello_release_evidence e
  join public.avello_platform_roles r on r.user_id=e.approved_by and r.role='release_manager' and r.revoked_at is null
  where e.module_id=module and e.document_hash=fingerprint and e.approved_by<>actor and e.expires_at>now();
  if evidence_count<>7 then raise exception 'Seven independent release gates required for this exact configuration'; end if;
 end if;
 select entry_hash into previous from public.avello_control_audit where module_id=module order by version desc limit 1;
 previous := coalesce(previous,'GENESIS');
 update public.avello_module_policies set document=policy,version=version+1,updated_at=now() where module_id=module;
 insert into public.avello_control_audit(module_id,version,actor_id,reason,document,previous_hash,entry_hash)
 values(module,current_version+1,actor,change_reason,policy,previous,encode(sha256(convert_to(jsonb_build_array(previous,module,current_version+1,actor,change_reason,policy)::text,'UTF8')),'hex'));
 return current_version+1;
end $$;
revoke all on function public.avello_update_module(uuid,text,integer,jsonb,text) from public;
revoke all on public.avello_platform_roles, public.avello_module_policies, public.avello_release_evidence, public.avello_control_audit from public;

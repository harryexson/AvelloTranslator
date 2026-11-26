-- REVIEW ONLY. Additive; creates new tables only. Not applied to any hosted database.
-- Server-side registry for language directions. RLS is enabled with NO policies, so anon/authenticated
-- roles cannot read or write; access is through the service role from the backend only.
create table public.language_registry (
 code text primary key check (code ~ '^[a-z]{2,3}(-[A-Z][a-z]{3})?(-([A-Z]{2}|[0-9]{3}))?$'),
 name text not null,
 dialect text,
 asr text not null default 'unknown' check (asr in ('unknown','unsupported','supported')),
 text_translation text not null default 'unknown' check (text_translation in ('unknown','unsupported','supported')),
 tts text not null default 'unknown' check (tts in ('unknown','unsupported','supported')),
 native_s2s text not null default 'unknown' check (native_s2s in ('unknown','unsupported','supported')),
 created_at timestamptz not null default now()
);
create table public.language_directions (
 id uuid primary key default gen_random_uuid(),
 source text not null references public.language_registry(code),
 target text not null references public.language_registry(code),
 provider text not null,
 model text not null,
 status text not null default 'registered' check (status in ('unsupported','registered','development','internal_testing','beta','certified','production','suspended')),
 suspended_from text check (suspended_from is null or suspended_from in ('unsupported','registered','development','internal_testing','beta','certified','production')),
 modes text[] not null default '{}' check (modes <@ array['native_s2s','cascade','caption_only']),
 scope_modules text[] not null default '{}' check (scope_modules <@ array['face_to_face','phone_voip','meetings','video']),
 scope_countries text[] not null default '{}',
 scope_plans text[] not null default '{}',
 scope_cohorts text[] not null default '{}',
 evidence jsonb not null default '[]'::jsonb check (jsonb_typeof(evidence)='array'),
 approved_by text,
 updated_at timestamptz not null default now(),
 check (source <> target),
 unique (source, target, provider, model),
 -- Database-level floor mirroring the application rules; the application remains the primary enforcer.
 check (status not in ('beta','certified','production') or jsonb_array_length(evidence) > 0),
 check (status not in ('certified','production') or (approved_by is not null and cardinality(modes) > 0))
);
create index language_directions_pair on public.language_directions (source, target) where status <> 'unsupported';
create table public.language_direction_history (
 id bigint generated always as identity primary key,
 direction_id uuid not null,
 from_status text, to_status text not null, approved_by text,
 changed_at timestamptz not null default now()
);
create function public.language_direction_log() returns trigger language plpgsql as $$
begin
 if tg_op = 'INSERT' or new.status is distinct from old.status then
  insert into public.language_direction_history(direction_id, from_status, to_status, approved_by)
  values (new.id, case when tg_op = 'UPDATE' then old.status end, new.status, new.approved_by);
 end if;
 new.updated_at := now();
 return new;
end $$;
create trigger language_direction_log before insert or update on public.language_directions
 for each row execute function public.language_direction_log();
create function public.language_history_append_only() returns trigger language plpgsql as $$
begin raise exception 'language_direction_history is append-only'; end $$;
create trigger language_history_no_change before update or delete on public.language_direction_history
 for each row execute function public.language_history_append_only();
alter table public.language_registry enable row level security;
alter table public.language_directions enable row level security;
alter table public.language_direction_history enable row level security;
revoke all on public.language_registry, public.language_directions, public.language_direction_history from anon, authenticated;
grant all on public.language_registry, public.language_directions, public.language_direction_history to service_role;

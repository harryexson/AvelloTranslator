-- DESIGN DRAFT ONLY. Not in the migration runner; never applied automatically.
-- Reuse avello_users, billing_accounts, billing_members and billing usage ledger.
create table public.avello_media_sessions (
 id uuid primary key default gen_random_uuid(),account_id uuid not null references public.billing_accounts(id),
 host_user_id uuid not null references public.avello_users(id),module smallint not null check(module in(2,3,4)),
 state text not null check(state in('created','active','reconnecting','ended','failed')),
 mode text not null check(mode in('turn_taking','continuous')),max_participants int not null check(max_participants between 2 and 8),
 expires_at timestamptz not null,created_at timestamptz not null default now(),ended_at timestamptz,
 transcript_consent_version int,recording_consent_version int
);
create table public.avello_media_participants (
 session_id uuid references public.avello_media_sessions(id) on delete cascade,user_id uuid references public.avello_users(id),
 language text not null,role text not null check(role in('host','guest')),joined_at timestamptz,left_at timestamptz,
 transcript_consented_at timestamptz,recording_consented_at timestamptz,primary key(session_id,user_id)
);
create table public.avello_media_invitations (
 id uuid primary key default gen_random_uuid(),session_id uuid not null references public.avello_media_sessions(id) on delete cascade,
 token_hash text unique not null,invited_user_id uuid not null references public.avello_users(id),
 expires_at timestamptz not null,consumed_at timestamptz,revoked_at timestamptz
);
alter table public.avello_media_sessions enable row level security;
alter table public.avello_media_participants enable row level security;
alter table public.avello_media_invitations enable row level security;
revoke all on public.avello_media_sessions,public.avello_media_participants,public.avello_media_invitations from public;
-- No access policies yet: deny by default. Before application, implement membership,
-- participant isolation, invite single-use transactions, retention and atomic usage reservation.

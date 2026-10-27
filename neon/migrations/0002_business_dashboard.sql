-- Business dashboard presence and administration support. Safe to apply repeatedly.
create table if not exists public.billing_devices (
 id uuid primary key default gen_random_uuid(),
 account_id uuid not null references public.billing_accounts(id) on delete cascade,
 device_key uuid not null,
 name text not null check (char_length(name) between 2 and 80),
 device_type text not null check (device_type in ('phone','tablet','computer')),
 is_shared boolean not null default false,
 registered_by uuid not null references public.avello_users(id),
 last_seen_by uuid not null references public.avello_users(id),
 created_at timestamptz not null default now(),
 last_seen_at timestamptz not null default now(),
 revoked_at timestamptz,
 unique(account_id, device_key)
);
create index if not exists billing_devices_presence_idx on public.billing_devices(account_id,last_seen_at desc) where revoked_at is null;
create or replace function public.billing_create_account(actor uuid,account_kind text,account_name text,account_country text,account_industry text,contact_email text) returns uuid
language plpgsql security invoker set search_path='' as $$
declare account uuid;begin
 insert into public.billing_accounts(owner_id,kind,name,country,industry,billing_email) values(actor,account_kind,account_name,account_country,account_industry,contact_email)
 on conflict(owner_id,kind) do nothing returning id into account;
 if account is null then select id into account from public.billing_accounts where owner_id=actor and kind=account_kind; end if;
 insert into public.billing_members(account_id,user_id,role) values(account,actor,'owner') on conflict do nothing;
 if account_kind='business' and not exists(select 1 from public.billing_locations where account_id=account) then
  insert into public.billing_locations(account_id,name) values(account,'Main location');
 end if;
 return account;
end $$;

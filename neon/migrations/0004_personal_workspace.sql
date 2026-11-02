-- Preserve all subscription rows, identifiers, quotas and existing workspace IDs.
-- Missing personal workspaces receive Free access by existing server plan resolution.
-- No paid subscription or billing-provider record is created.
create or replace function public.avello_personal_workspace_on_signup() returns trigger language plpgsql as $$
begin
 perform public.billing_create_account(new.id,'consumer','Personal account',null,'',new.email);
 return new;
end $$;
drop trigger if exists avello_personal_workspace_on_signup on public.avello_users;
create trigger avello_personal_workspace_on_signup after insert on public.avello_users
 for each row execute function public.avello_personal_workspace_on_signup();
insert into public.billing_accounts(owner_id,kind,name,country,industry,billing_email)
 select id,'consumer','Personal account',null,'',email from public.avello_users
 on conflict(owner_id,kind) do nothing;
insert into public.billing_members(account_id,user_id,role)
 select a.id,a.owner_id,'owner' from public.billing_accounts a where a.kind='consumer'
 on conflict(account_id,user_id) do nothing;

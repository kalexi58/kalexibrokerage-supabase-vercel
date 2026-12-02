-- Return active employee profiles for payroll setup, excluding linked agent identities.
create or replace function public.get_payroll_eligible_profiles()
returns table(profile_id uuid,full_name text,status text)
language plpgsql
security definer
set search_path=public
as $$
begin
  if auth.uid() is null or not (
    public.has_permission(auth.uid(),'finance.payroll.manage')
    or public.has_permission(auth.uid(),'finance.payroll.view')
  ) then
    raise exception 'Payroll access permission is required.';
  end if;
  return query
    select p.id,p.full_name,p.status::text
    from public.profiles p
    where p.status='active'
      and not exists(select 1 from public.agents a where a.user_id=p.id)
    order by p.full_name;
end;
$$;
revoke all on function public.get_payroll_eligible_profiles() from public,anon;
grant execute on function public.get_payroll_eligible_profiles() to authenticated,service_role;

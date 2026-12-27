create or replace function public.match_requirement_properties(p_requirement_id uuid)
returns integer language plpgsql security definer
set search_path = public set row_security = off
as $$
declare
  v_user_id uuid := auth.uid();
  v_requirement public.client_requirements%rowtype;
  v_count integer := 0;
begin
  if v_user_id is null then raise exception 'Authentication required'; end if;
  if not public.has_permission(v_user_id,'requirements.view')
     or not public.has_permission(v_user_id,'properties.view')
     or not (public.has_permission(v_user_id,'requirements.create') or public.has_permission(v_user_id,'requirements.edit')) then
    raise exception 'You do not have permission to match requirements with properties.';
  end if;
  select * into v_requirement from public.client_requirements where id = p_requirement_id and archived_at is null;
  if not found then raise exception 'Requirement not found.'; end if;
  if v_requirement.sector <> 'Real Estate & Land' then return 0; end if;

  insert into public.property_requirement_matches(requirement_id, property_id, score, reasons, created_by)
  select v_requirement.id, p.id,
    least(100,
      40
      + case when (v_requirement.budget_min is not null or v_requirement.budget_max is not null)
        and p.asking_price is not null
        and coalesce(p.currency,'UGX') = coalesce(v_requirement.currency,'UGX')
        and p.asking_price >= coalesce(v_requirement.budget_min, 0)
        and p.asking_price <= coalesce(v_requirement.budget_max, 999999999999999) then 30 else 0 end
      + case when v_requirement.district is not null and p.district is not null
        and lower(trim(v_requirement.district)) = lower(trim(p.district)) then 25 else 0 end
      + case when v_requirement.location is not null and p.location is not null
        and lower(p.location) like '%' || lower(v_requirement.location) || '%' then 20 else 0 end
    ),
    jsonb_build_array('Real estate sector match')
      || case when (v_requirement.budget_min is not null or v_requirement.budget_max is not null)
        and p.asking_price is not null
        and coalesce(p.currency,'UGX') = coalesce(v_requirement.currency,'UGX')
        and p.asking_price >= coalesce(v_requirement.budget_min, 0)
        and p.asking_price <= coalesce(v_requirement.budget_max, 999999999999999)
        then jsonb_build_array('Asking price is within the client budget and currency') else '[]'::jsonb end
      || case when v_requirement.district is not null and p.district is not null
        and lower(trim(v_requirement.district)) = lower(trim(p.district))
        then jsonb_build_array('District match: ' || p.district) else '[]'::jsonb end
      || case when v_requirement.location is not null and p.location is not null
        and lower(p.location) like '%' || lower(v_requirement.location) || '%'
        then jsonb_build_array('Location match: ' || p.location) else '[]'::jsonb end,
    v_user_id
  from public.properties p
  where p.archived_at is null and p.status in ('available','pending_verification')
    and coalesce(lower(p.verification_status),'') not in ('rejected','declined')
  on conflict (requirement_id, property_id) do update
    set score = excluded.score, reasons = excluded.reasons, updated_at = now();
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;
revoke all on function public.match_requirement_properties(uuid) from public, anon;
grant execute on function public.match_requirement_properties(uuid) to authenticated;

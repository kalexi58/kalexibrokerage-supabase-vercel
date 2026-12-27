create or replace function public.create_initial_requirement_for_client(
  p_client_id uuid,
  p_title text,
  p_description text
)
returns uuid language plpgsql security definer
set search_path = public set row_security = off
as $$
declare
  v_user_id uuid := auth.uid();
  v_sector text;
  v_requirement_id uuid;
begin
  if v_user_id is null then raise exception 'Authentication required'; end if;
  if not (public.has_permission(v_user_id, 'clients.create') or public.has_permission(v_user_id, 'requirements.create')) then
    raise exception 'You do not have permission to register a client requirement.';
  end if;
  if length(trim(coalesce(p_title,''))) < 3 then raise exception 'A requirement title must contain at least three characters.'; end if;

  select sector into v_sector
  from public.clients
  where id = p_client_id and archived_at is null
    and (registered_by = v_user_id or public.has_permission(v_user_id, 'clients.edit'));
  if v_sector is null then raise exception 'The client record could not be verified for this requirement.'; end if;

  insert into public.client_requirements(client_id, sector, title, description, priority, status, created_by)
  values (p_client_id, v_sector, left(trim(p_title), 160), nullif(trim(coalesce(p_description,'')), ''), 'medium', 'open', v_user_id)
  returning id into v_requirement_id;

  insert into public.opportunity_matches(requirement_id, opportunity_id, score, reasons, created_by)
  select v_requirement_id, o.id, 40, jsonb_build_array('Sector match: ' || o.sector), v_user_id
  from public.opportunities o
  where o.sector = v_sector and o.archived_at is null;

  return v_requirement_id;
end;
$$;

revoke all on function public.create_initial_requirement_for_client(uuid,text,text) from public, anon;
grant execute on function public.create_initial_requirement_for_client(uuid,text,text) to authenticated;

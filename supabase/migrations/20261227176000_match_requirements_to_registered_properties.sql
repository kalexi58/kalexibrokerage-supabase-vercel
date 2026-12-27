create table if not exists public.property_requirement_matches (
  id uuid primary key default gen_random_uuid(),
  requirement_id uuid not null references public.client_requirements(id) on delete cascade,
  property_id uuid not null references public.properties(id) on delete cascade,
  score integer not null default 0 check (score between 0 and 100),
  reasons jsonb not null default '[]'::jsonb,
  status text not null default 'suggested',
  reviewed_by uuid references auth.users(id) on delete set null,
  reviewed_at timestamptz,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(requirement_id, property_id)
);
create index if not exists property_requirement_matches_requirement_idx on public.property_requirement_matches(requirement_id, score desc);
create index if not exists property_requirement_matches_property_idx on public.property_requirement_matches(property_id);
alter table public.property_requirement_matches enable row level security;
revoke all on public.property_requirement_matches from anon, authenticated;
grant select on public.property_requirement_matches to authenticated;

drop policy if exists property_requirement_matches_read on public.property_requirement_matches;
create policy property_requirement_matches_read on public.property_requirement_matches for select to authenticated
using (public.has_permission(auth.uid(),'requirements.view') and public.has_permission(auth.uid(),'properties.view'));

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
  select
    v_requirement.id, p.id,
    least(100,
      40
      + case when (v_requirement.budget_min is not null or v_requirement.budget_max is not null)
        and p.asking_price is not null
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
        and p.asking_price >= coalesce(v_requirement.budget_min, 0)
        and p.asking_price <= coalesce(v_requirement.budget_max, 999999999999999)
        then jsonb_build_array('Asking price is within the client budget') else '[]'::jsonb end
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

create or replace function public.create_initial_requirement_for_client(
  p_client_id uuid, p_title text, p_description text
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
  select sector into v_sector from public.clients
  where id = p_client_id and archived_at is null
    and (registered_by = v_user_id or public.has_permission(v_user_id, 'clients.edit'));
  if v_sector is null then raise exception 'The client record could not be verified for this requirement.'; end if;
  insert into public.client_requirements(client_id, sector, title, description, priority, status, created_by)
  values (p_client_id, v_sector, left(trim(p_title), 160), nullif(trim(coalesce(p_description,'')), ''), 'medium', 'open', v_user_id)
  returning id into v_requirement_id;
  insert into public.opportunity_matches(requirement_id, opportunity_id, score, reasons, created_by)
  select v_requirement_id, o.id, 40, jsonb_build_array('Sector match: ' || o.sector), v_user_id
  from public.opportunities o where o.sector = v_sector and o.archived_at is null;
  if public.has_permission(v_user_id,'properties.view')
     and (public.has_permission(v_user_id,'requirements.create') or public.has_permission(v_user_id,'requirements.edit')) then
    perform public.match_requirement_properties(v_requirement_id);
  end if;
  return v_requirement_id;
end;
$$;
revoke all on function public.create_initial_requirement_for_client(uuid,text,text) from public, anon;
grant execute on function public.create_initial_requirement_for_client(uuid,text,text) to authenticated;

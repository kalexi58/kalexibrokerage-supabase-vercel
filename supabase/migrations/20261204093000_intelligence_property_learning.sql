-- Imported legacy records may not have an attributable creating user.
alter table public.intelligence_entities alter column created_by drop not null;

-- Automatically seed reviewable knowledge from property, client and company records.
create unique index if not exists intelligence_entities_type_normalized_uidx
  on public.intelligence_entities(entity_type, normalized_name);

create or replace function public.capture_property_intelligence()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  actor uuid := coalesce(new.created_by, auth.uid());
begin
  if auth.uid() is null or not (
    public.has_permission(auth.uid(), 'properties.create')
    or public.has_permission(auth.uid(), 'properties.edit')
    or public.has_permission(auth.uid(), 'properties.view')
  ) then
    return new;
  end if;

  if nullif(trim(new.name), '') is not null then
    insert into public.intelligence_entities(entity_type, canonical_name, normalized_name, description, metadata, verification_status, created_by)
    values ('property', trim(new.name), lower(trim(new.name)), nullif(trim(new.description), ''),
      jsonb_build_object('source_table','properties','property_id',new.id,'property_ref',new.property_ref,'category',new.category,'location',new.location,'record_status',new.status),
      'needs_review', actor)
    on conflict (entity_type, normalized_name) do update
      set description = coalesce(excluded.description, intelligence_entities.description),
          metadata = intelligence_entities.metadata || excluded.metadata,
          updated_at = now();
  end if;

  if nullif(trim(new.location), '') is not null then
    insert into public.intelligence_entities(entity_type, canonical_name, normalized_name, description, metadata, verification_status, created_by)
    values ('location', trim(new.location), lower(trim(new.location)), 'Location referenced by a Kalexi property record.',
      jsonb_build_object('source_table','properties','property_id',new.id,'property_ref',new.property_ref,'district_or_locality',new.location),
      'needs_review', actor)
    on conflict (entity_type, normalized_name) do update
      set metadata = intelligence_entities.metadata || excluded.metadata,
          updated_at = now();
  end if;
  return new;
end;
$$;

create or replace function public.capture_company_intelligence()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare actor uuid := coalesce(new.created_by, auth.uid());
begin
  if auth.uid() is null or not (
    public.has_permission(auth.uid(), 'clients.create')
    or public.has_permission(auth.uid(), 'clients.edit')
    or public.has_permission(auth.uid(), 'research.create')
  ) then return new; end if;

  if nullif(trim(new.name), '') is not null then
    insert into public.intelligence_entities(entity_type, canonical_name, normalized_name, description, metadata, verification_status, created_by)
    values ('company', trim(new.name), lower(trim(new.name)), nullif(trim(new.address), ''),
      jsonb_build_object('source_table','companies','company_id',new.id,'company_ref',new.company_ref,'registration_number',new.registration_number,'country',new.country,'record_status',new.status),
      'needs_review', actor)
    on conflict (entity_type, normalized_name) do update
      set metadata = intelligence_entities.metadata || excluded.metadata,
          updated_at = now();
  end if;
  return new;
end;
$$;

create or replace function public.capture_client_intelligence()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  actor uuid := coalesce(new.registered_by, auth.uid());
  entity_name text := coalesce(nullif(trim(new.full_name), ''), nullif(trim(new.company_name), ''));
  entity_kind text := case when lower(coalesce(new.client_type,'')) like '%corporate%' or lower(coalesce(new.client_type,'')) like '%company%' then 'company' else 'person' end;
begin
  if auth.uid() is null or not (
    public.has_permission(auth.uid(), 'clients.create')
    or public.has_permission(auth.uid(), 'clients.edit')
    or public.has_permission(auth.uid(), 'research.create')
  ) then return new; end if;

  if entity_name is not null then
    insert into public.intelligence_entities(entity_type, canonical_name, normalized_name, description, metadata, verification_status, created_by)
    values (entity_kind, entity_name, lower(entity_name), null,
      jsonb_build_object('source_table','clients','client_id',new.id,'client_ref',new.client_ref,'client_type',new.client_type,'sector',new.sector,'branch',new.branch,'record_status',new.status),
      'needs_review', actor)
    on conflict (entity_type, normalized_name) do update
      set metadata = intelligence_entities.metadata || excluded.metadata,
          updated_at = now();
  end if;
  return new;
end;
$$;

drop trigger if exists properties_capture_intelligence on public.properties;
create trigger properties_capture_intelligence after insert or update of name, description, location, category, status on public.properties
for each row execute function public.capture_property_intelligence();

drop trigger if exists companies_capture_intelligence on public.companies;
create trigger companies_capture_intelligence after insert or update of name, registration_number, country, status on public.companies
for each row execute function public.capture_company_intelligence();

drop trigger if exists clients_capture_intelligence on public.clients;
create trigger clients_capture_intelligence after insert or update of full_name, company_name, client_type, sector, branch, status on public.clients
for each row execute function public.capture_client_intelligence();

revoke all on function public.capture_property_intelligence() from public, anon, authenticated;
revoke all on function public.capture_company_intelligence() from public, anon, authenticated;
revoke all on function public.capture_client_intelligence() from public, anon, authenticated;

-- Backfill existing property, company and client records as unverified knowledge.
insert into public.intelligence_entities(entity_type, canonical_name, normalized_name, description, metadata, verification_status, created_by)
select distinct on (lower(trim(p.name))) 'property', trim(p.name), lower(trim(p.name)), nullif(trim(p.description), ''),
  jsonb_build_object('source_table','properties','property_id',p.id,'property_ref',p.property_ref,'category',p.category,'location',p.location,'record_status',p.status),
  'needs_review', p.created_by
from public.properties p
where nullif(trim(p.name),'') is not null
order by lower(trim(p.name)), p.updated_at desc
on conflict (entity_type, normalized_name) do update set metadata = intelligence_entities.metadata || excluded.metadata, updated_at = now();

insert into public.intelligence_entities(entity_type, canonical_name, normalized_name, description, metadata, verification_status, created_by)
select distinct on (lower(trim(p.location))) 'location', trim(p.location), lower(trim(p.location)), 'Location referenced by a Kalexi property record.',
  jsonb_build_object('source_table','properties','property_id',p.id,'property_ref',p.property_ref,'district_or_locality',p.location),
  'needs_review', p.created_by
from public.properties p
where nullif(trim(p.location),'') is not null
order by lower(trim(p.location)), p.updated_at desc
on conflict (entity_type, normalized_name) do update set metadata = intelligence_entities.metadata || excluded.metadata, updated_at = now();

insert into public.intelligence_entities(entity_type, canonical_name, normalized_name, description, metadata, verification_status, created_by)
select distinct on (lower(trim(c.name))) 'company', trim(c.name), lower(trim(c.name)), nullif(trim(c.address), ''),
  jsonb_build_object('source_table','companies','company_id',c.id,'company_ref',c.company_ref,'registration_number',c.registration_number,'country',c.country,'record_status',c.status),
  'needs_review', c.created_by
from public.companies c
where nullif(trim(c.name),'') is not null
order by lower(trim(c.name)), c.updated_at desc
on conflict (entity_type, normalized_name) do update set metadata = intelligence_entities.metadata || excluded.metadata, updated_at = now();

insert into public.intelligence_entities(entity_type, canonical_name, normalized_name, metadata, verification_status, created_by)
select distinct on (entity_type, normalized_name) entity_type, entity_name, normalized_name, metadata, 'needs_review', registered_by
from (
  select case when lower(coalesce(c.client_type,'')) like '%corporate%' or lower(coalesce(c.client_type,'')) like '%company%' then 'company' else 'person' end as entity_type,
    coalesce(nullif(trim(c.full_name),''),nullif(trim(c.company_name),'')) as entity_name,
    lower(coalesce(nullif(trim(c.full_name),''),nullif(trim(c.company_name),''))) as normalized_name,
    jsonb_build_object('source_table','clients','client_id',c.id,'client_ref',c.client_ref,'client_type',c.client_type,'sector',c.sector,'branch',c.branch,'record_status',c.status) as metadata,
    c.registered_by as registered_by, c.created_at
  from public.clients c
) c
where entity_name is not null
order by entity_type, normalized_name, created_at desc
on conflict (entity_type, normalized_name) do update set metadata = intelligence_entities.metadata || excluded.metadata, updated_at = now();

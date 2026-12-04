-- Kalexi Intelligence platform foundation: reports, reusable knowledge graph and Land Watch.
create table if not exists public.intelligence_reports (
  id uuid primary key default gen_random_uuid(),
  report_ref text not null unique default ('KDI-' || upper(substr(replace(gen_random_uuid()::text,'-',''),1,10))),
  subject text not null,
  research_question text,
  executive_summary text not null,
  report_body jsonb not null default '{}'::jsonb,
  evidence_snapshot jsonb not null default '{}'::jsonb,
  status text not null default 'preliminary' check (status in ('preliminary','under_review','approved','rejected','superseded')),
  generated_by uuid not null default auth.uid() references auth.users(id),
  reviewed_by uuid references auth.users(id),
  reviewed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists intelligence_reports_subject_idx on public.intelligence_reports using gin (to_tsvector('simple', subject));
create index if not exists intelligence_reports_created_idx on public.intelligence_reports(created_at desc);
alter table public.intelligence_reports enable row level security;
drop policy if exists intelligence_reports_read on public.intelligence_reports;
create policy intelligence_reports_read on public.intelligence_reports for select to authenticated using (public.has_permission(auth.uid(),'research.view'));
drop policy if exists intelligence_reports_insert on public.intelligence_reports;
create policy intelligence_reports_insert on public.intelligence_reports for insert to authenticated with check (generated_by = auth.uid() and public.has_permission(auth.uid(),'research.create'));
drop policy if exists intelligence_reports_update on public.intelligence_reports;
create policy intelligence_reports_update on public.intelligence_reports for update to authenticated using (public.has_permission(auth.uid(),'research.edit')) with check (public.has_permission(auth.uid(),'research.edit'));
revoke all on public.intelligence_reports from anon;
grant select, insert, update on public.intelligence_reports to authenticated;
grant all on public.intelligence_reports to service_role;

create table if not exists public.intelligence_entities (
  id uuid primary key default gen_random_uuid(),
  entity_type text not null check (entity_type in ('person','company','property','location','transaction','document','other')),
  canonical_name text not null,
  normalized_name text not null,
  aliases text[] not null default '{}',
  description text,
  metadata jsonb not null default '{}'::jsonb,
  verification_status text not null default 'unverified' check (verification_status in ('unverified','needs_review','corroborated','verified','disputed','rejected')),
  source_memory_ids uuid[] not null default '{}',
  created_by uuid not null default auth.uid() references auth.users(id),
  reviewed_by uuid references auth.users(id),
  reviewed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists intelligence_entities_name_idx on public.intelligence_entities using gin (to_tsvector('simple', canonical_name));
create index if not exists intelligence_entities_type_idx on public.intelligence_entities(entity_type, verification_status);
alter table public.intelligence_entities enable row level security;
drop policy if exists intelligence_entities_read on public.intelligence_entities;
create policy intelligence_entities_read on public.intelligence_entities for select to authenticated using (public.has_permission(auth.uid(),'research.view'));
drop policy if exists intelligence_entities_insert on public.intelligence_entities;
create policy intelligence_entities_insert on public.intelligence_entities for insert to authenticated with check (created_by = auth.uid() and public.has_permission(auth.uid(),'research.create'));
drop policy if exists intelligence_entities_update on public.intelligence_entities;
create policy intelligence_entities_update on public.intelligence_entities for update to authenticated using (public.has_permission(auth.uid(),'research.edit')) with check (public.has_permission(auth.uid(),'research.edit'));
revoke all on public.intelligence_entities from anon;
grant select, insert, update on public.intelligence_entities to authenticated;
grant all on public.intelligence_entities to service_role;

create table if not exists public.intelligence_relationships (
  id uuid primary key default gen_random_uuid(),
  from_entity_id uuid not null references public.intelligence_entities(id) on delete cascade,
  to_entity_id uuid not null references public.intelligence_entities(id) on delete cascade,
  relationship_type text not null,
  description text,
  evidence jsonb not null default '{}'::jsonb,
  verification_status text not null default 'unverified' check (verification_status in ('unverified','needs_review','corroborated','verified','disputed','rejected')),
  created_by uuid not null default auth.uid() references auth.users(id),
  reviewed_by uuid references auth.users(id),
  reviewed_at timestamptz,
  created_at timestamptz not null default now(),
  check (from_entity_id <> to_entity_id)
);
create index if not exists intelligence_relationships_from_idx on public.intelligence_relationships(from_entity_id);
create index if not exists intelligence_relationships_to_idx on public.intelligence_relationships(to_entity_id);
alter table public.intelligence_relationships enable row level security;
drop policy if exists intelligence_relationships_read on public.intelligence_relationships;
create policy intelligence_relationships_read on public.intelligence_relationships for select to authenticated using (public.has_permission(auth.uid(),'research.view'));
drop policy if exists intelligence_relationships_insert on public.intelligence_relationships;
create policy intelligence_relationships_insert on public.intelligence_relationships for insert to authenticated with check (created_by = auth.uid() and public.has_permission(auth.uid(),'research.create'));
drop policy if exists intelligence_relationships_update on public.intelligence_relationships;
create policy intelligence_relationships_update on public.intelligence_relationships for update to authenticated using (public.has_permission(auth.uid(),'research.edit')) with check (public.has_permission(auth.uid(),'research.edit'));
revoke all on public.intelligence_relationships from anon;
grant select, insert, update on public.intelligence_relationships to authenticated;
grant all on public.intelligence_relationships to service_role;

create table if not exists public.land_watch_sites (
  id uuid primary key default gen_random_uuid(),
  site_ref text not null unique default ('KLW-' || upper(substr(replace(gen_random_uuid()::text,'-',''),1,10))),
  property_id uuid,
  owner_client_id uuid,
  owner_name text not null,
  owner_contact text,
  site_name text not null,
  district text,
  county text,
  subcounty text,
  parish text,
  village text,
  address text,
  latitude numeric(10,7),
  longitude numeric(10,7),
  boundary_description text,
  land_size numeric(14,3),
  land_size_unit text default 'acres',
  monitoring_frequency text not null default 'monthly' check (monitoring_frequency in ('weekly','fortnightly','monthly','quarterly','custom')),
  next_inspection_at timestamptz,
  assigned_to uuid references auth.users(id),
  status text not null default 'active' check (status in ('active','paused','closed','attention_required')),
  notes text,
  created_by uuid not null default auth.uid() references auth.users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists land_watch_sites_status_idx on public.land_watch_sites(status, next_inspection_at);
create index if not exists land_watch_sites_location_idx on public.land_watch_sites(district, county, subcounty);
alter table public.land_watch_sites enable row level security;
drop policy if exists land_watch_sites_read on public.land_watch_sites;
create policy land_watch_sites_read on public.land_watch_sites for select to authenticated using (public.has_permission(auth.uid(),'land_watch.view'));
drop policy if exists land_watch_sites_insert on public.land_watch_sites;
create policy land_watch_sites_insert on public.land_watch_sites for insert to authenticated with check (created_by = auth.uid() and public.has_permission(auth.uid(),'land_watch.create'));
drop policy if exists land_watch_sites_update on public.land_watch_sites;
create policy land_watch_sites_update on public.land_watch_sites for update to authenticated using (public.has_permission(auth.uid(),'land_watch.edit')) with check (public.has_permission(auth.uid(),'land_watch.edit'));
revoke all on public.land_watch_sites from anon;
grant select, insert, update on public.land_watch_sites to authenticated;
grant all on public.land_watch_sites to service_role;

create table if not exists public.land_watch_inspections (
  id uuid primary key default gen_random_uuid(),
  site_id uuid not null references public.land_watch_sites(id) on delete cascade,
  inspection_ref text not null unique default ('LWI-' || upper(substr(replace(gen_random_uuid()::text,'-',''),1,10))),
  inspected_at timestamptz not null default now(),
  inspector_id uuid references auth.users(id),
  inspection_type text not null default 'routine' check (inspection_type in ('routine','boundary','incident_follow_up','client_requested')),
  condition text not null default 'satisfactory' check (condition in ('satisfactory','attention_required','incident_reported')),
  summary text not null,
  boundary_notes text,
  latitude numeric(10,7),
  longitude numeric(10,7),
  gps_accuracy_m numeric(8,2),
  photographs jsonb not null default '[]'::jsonb,
  documents jsonb not null default '[]'::jsonb,
  recommendations text,
  next_inspection_at timestamptz,
  created_by uuid not null default auth.uid() references auth.users(id),
  created_at timestamptz not null default now()
);
create index if not exists land_watch_inspections_site_idx on public.land_watch_inspections(site_id, inspected_at desc);
alter table public.land_watch_inspections enable row level security;
drop policy if exists land_watch_inspections_read on public.land_watch_inspections;
create policy land_watch_inspections_read on public.land_watch_inspections for select to authenticated using (public.has_permission(auth.uid(),'land_watch.view'));
drop policy if exists land_watch_inspections_insert on public.land_watch_inspections;
create policy land_watch_inspections_insert on public.land_watch_inspections for insert to authenticated with check (created_by = auth.uid() and public.has_permission(auth.uid(),'land_watch.create'));
drop policy if exists land_watch_inspections_update on public.land_watch_inspections;
create policy land_watch_inspections_update on public.land_watch_inspections for update to authenticated using (public.has_permission(auth.uid(),'land_watch.edit')) with check (public.has_permission(auth.uid(),'land_watch.edit'));
revoke all on public.land_watch_inspections from anon;
grant select, insert, update on public.land_watch_inspections to authenticated;
grant all on public.land_watch_inspections to service_role;

create table if not exists public.land_watch_incidents (
  id uuid primary key default gen_random_uuid(),
  site_id uuid not null references public.land_watch_sites(id) on delete cascade,
  inspection_id uuid references public.land_watch_inspections(id) on delete set null,
  incident_ref text not null unique default ('LWI-' || upper(substr(replace(gen_random_uuid()::text,'-',''),1,10))),
  incident_type text not null check (incident_type in ('encroachment','boundary_disturbance','trespass','unauthorized_activity','dispute','damage','other')),
  severity text not null default 'medium' check (severity in ('low','medium','high','critical')),
  description text not null,
  occurred_at timestamptz,
  status text not null default 'open' check (status in ('open','investigating','referred','resolved','closed')),
  evidence jsonb not null default '[]'::jsonb,
  resolution_notes text,
  reported_by uuid not null default auth.uid() references auth.users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists land_watch_incidents_site_idx on public.land_watch_incidents(site_id, status, created_at desc);
alter table public.land_watch_incidents enable row level security;
drop policy if exists land_watch_incidents_read on public.land_watch_incidents;
create policy land_watch_incidents_read on public.land_watch_incidents for select to authenticated using (public.has_permission(auth.uid(),'land_watch.view'));
drop policy if exists land_watch_incidents_insert on public.land_watch_incidents;
create policy land_watch_incidents_insert on public.land_watch_incidents for insert to authenticated with check (reported_by = auth.uid() and public.has_permission(auth.uid(),'land_watch.create'));
drop policy if exists land_watch_incidents_update on public.land_watch_incidents;
create policy land_watch_incidents_update on public.land_watch_incidents for update to authenticated using (public.has_permission(auth.uid(),'land_watch.edit')) with check (public.has_permission(auth.uid(),'land_watch.edit'));
revoke all on public.land_watch_incidents from anon;
grant select, insert, update on public.land_watch_incidents to authenticated;
grant all on public.land_watch_incidents to service_role;


-- Grant the initial Land Watch module permissions to the operational roles.
-- Super Admin retains full access through the existing permission model.
insert into public.role_permissions (role_key, permission)
values
  ('super_admin','land_watch.view'),('super_admin','land_watch.create'),('super_admin','land_watch.edit'),('super_admin','land_watch.export'),
  ('management','land_watch.view'),('management','land_watch.create'),('management','land_watch.edit'),('management','land_watch.export'),
  ('verification_officer','land_watch.view'),('verification_officer','land_watch.create'),('verification_officer','land_watch.edit'),
  ('risk_officer','land_watch.view'),('risk_officer','land_watch.create'),('risk_officer','land_watch.edit')
on conflict (role_key, permission) do nothing;

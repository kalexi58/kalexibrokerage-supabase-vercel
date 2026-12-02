-- Maintenance-managed feature release registry.
-- Only public progress metadata is exposed; all writes remain service-role-only.

create table if not exists public.system_feature_releases (
  id uuid primary key default gen_random_uuid(),
  feature_key text not null unique
    check (feature_key ~ '^[a-z0-9]+([_-][a-z0-9]+)*$'),
  name text not null check (length(btrim(name)) between 2 and 120),
  route_path text not null unique
    check (route_path like '/%' and route_path not like '//%' and route_path <> '/'),
  description text,
  status text not null default 'under_development'
    check (status in ('under_development', 'ready', 'hidden')),
  progress smallint not null default 0 check (progress between 0 and 100),
  created_by uuid references auth.users(id) on delete set null,
  updated_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists system_feature_releases_status_idx
  on public.system_feature_releases(status, updated_at desc);

alter table public.system_feature_releases enable row level security;
revoke all on table public.system_feature_releases from public, anon, authenticated;
grant all on table public.system_feature_releases to service_role;

create or replace function public.get_public_feature_releases()
returns table (
  feature_key text,
  name text,
  route_path text,
  description text,
  status text,
  progress smallint,
  updated_at timestamptz
)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select f.feature_key, f.name, f.route_path, f.description, f.status, f.progress, f.updated_at
  from public.system_feature_releases f
  where f.status = 'under_development'
  order by f.updated_at desc;
$$;

revoke all on function public.get_public_feature_releases() from public;
grant execute on function public.get_public_feature_releases() to anon, authenticated, service_role;

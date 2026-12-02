create or replace function public.get_database_storage_usage()
returns table (
  database_name text,
  used_bytes bigint,
  quota_bytes bigint,
  used_percent numeric,
  remaining_bytes bigint,
  measured_at timestamptz
)
language sql
security definer
set search_path = pg_catalog
as $$
  select
    current_database()::text,
    pg_database_size(current_database())::bigint,
    524288000::bigint,
    round((pg_database_size(current_database())::numeric / 524288000::numeric) * 100, 2),
    greatest(524288000::bigint - pg_database_size(current_database())::bigint, 0::bigint),
    clock_timestamp();
$$;

revoke all on function public.get_database_storage_usage() from public;
revoke all on function public.get_database_storage_usage() from anon;
revoke all on function public.get_database_storage_usage() from authenticated;
grant execute on function public.get_database_storage_usage() to service_role;

comment on function public.get_database_storage_usage() is
'Returns live Postgres database size against the Supabase Free plan 500 MB database-size quota. Callable only by service_role.';

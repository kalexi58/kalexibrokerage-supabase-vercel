-- Public, read-only release metadata for the application version footer.
-- Only the non-sensitive version label and release notes are exposed.
create or replace function public.get_public_system_release()
returns table (
  app_version text,
  app_release_notes text
)
language sql
stable
security definer
set search_path = public, pg_temp
as $function$
  select m.app_version, m.app_release_notes
  from public.system_maintenance m
  where m.id = 'global'
  limit 1;
$function$;

revoke all on function public.get_public_system_release() from public;
grant execute on function public.get_public_system_release() to anon, authenticated, service_role;

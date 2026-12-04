-- Keep intelligence analytics behind RLS instead of a SECURITY DEFINER reader.
alter table public.intelligence_trend_reports enable row level security;
drop policy if exists intelligence_trend_reports_read on public.intelligence_trend_reports;
create policy intelligence_trend_reports_read
  on public.intelligence_trend_reports
  for select to authenticated
  using (public.has_permission(auth.uid(), 'research.view'));

revoke all on public.intelligence_trend_reports from anon;
grant select on public.intelligence_trend_reports to authenticated;
grant all on public.intelligence_trend_reports to service_role;

create or replace function public.get_intelligence_reports(p_limit integer default 20)
returns table (
  id uuid,
  report_date date,
  generated_at timestamptz,
  report_type text,
  status text,
  summary jsonb,
  findings jsonb
)
language plpgsql
stable
security invoker
set search_path = public, pg_temp
as $function$
begin
  if auth.uid() is null then
    raise exception 'Authentication required' using errcode = '28000';
  end if;
  if not public.has_permission(auth.uid(), 'research.view') then
    raise exception 'Research view permission is required' using errcode = '42501';
  end if;
  return query
    select r.id, r.report_date, r.generated_at, r.report_type, r.status, r.summary, r.findings
    from public.intelligence_trend_reports r
    order by r.generated_at desc
    limit greatest(1, least(coalesce(p_limit, 20), 100));
end;
$function$;

revoke all on function public.get_intelligence_reports(integer) from public, anon;
grant execute on function public.get_intelligence_reports(integer) to authenticated, service_role;

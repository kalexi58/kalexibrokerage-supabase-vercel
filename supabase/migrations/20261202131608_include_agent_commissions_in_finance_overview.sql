create or replace function public.finance_overview_totals(
  _from date default null,
  _to date default null
)
returns table(metric text, currency text, amount numeric, record_count bigint)
language plpgsql
stable
security definer
set search_path = public
as $function$
begin
  if not public.maintenance_access_allowed()
     or not public.has_permission(auth.uid(), 'finance.view') then
    raise exception 'Finance view permission is required.';
  end if;

  return query
  select 'collected_volume'::text, t.currency, sum(t.amount)::numeric, count(*)::bigint
  from public.transactions t
  where t.status = 'cleared' and t.archived_at is null
    and (_from is null or t.occurred_on >= _from)
    and (_to is null or t.occurred_on <= _to)
  group by t.currency

  union all

  select 'open_invoice_value'::text, i.currency, sum(i.amount)::numeric, count(*)::bigint
  from public.invoices i
  where i.status in ('pending','overdue') and i.archived_at is null
    and (_from is null or coalesce(i.due_date, i.created_at::date) >= _from)
    and (_to is null or coalesce(i.due_date, i.created_at::date) <= _to)
  group by i.currency

  union all

  select 'recorded_commissions'::text, c.currency, sum(c.amount)::numeric, count(*)::bigint
  from public.commissions c
  where c.status <> 'archived' and c.archived_at is null
    and (_from is null or c.created_at::date >= _from)
    and (_to is null or c.created_at::date <= _to)
  group by c.currency

  union all

  select 'recorded_commissions'::text, l.currency, sum(l.net_payable)::numeric, count(*)::bigint
  from public.agent_commission_ledger l
  where l.status <> 'void'
    and (_from is null or l.created_at::date >= _from)
    and (_to is null or l.created_at::date <= _to)
  group by l.currency

  union all

  select 'awaiting_approval'::text, t.currency, sum(t.amount)::numeric, count(*)::bigint
  from public.transactions t
  where t.approval_status = 'pending' and t.archived_at is null
    and (_from is null or t.created_at::date >= _from)
    and (_to is null or t.created_at::date <= _to)
  group by t.currency;
end;
$function$;
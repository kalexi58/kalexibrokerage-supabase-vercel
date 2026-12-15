create or replace function public.finance_cash_available_balances()
returns table(
  account_id uuid,
  account_code text,
  account_name text,
  base_currency text,
  posted_balance numeric,
  pending_payments numeric,
  available_balance numeric
)
language plpgsql
stable
security definer
set search_path=public
as $function$
begin
  if not public.maintenance_access_allowed() or not public.has_permission(auth.uid(),'finance.view') then
    raise exception 'Finance view permission is required.';
  end if;
  return query
  select a.id,a.account_code,a.name,s.base_currency,
    coalesce(j.posted_balance,0)::numeric,
    coalesce(p.pending_payments,0)::numeric,
    (coalesce(j.posted_balance,0)-coalesce(p.pending_payments,0))::numeric
  from public.finance_accounts a
  cross join public.finance_settings s
  left join lateral (
    select sum(l.base_debit-l.base_credit) as posted_balance
    from public.finance_journal_lines l
    join public.finance_journal_entries e on e.id=l.journal_id and e.status='posted'
    where l.account_id=a.id
  ) j on true
  left join lateral (
    select sum(d.amount) as pending_payments
    from public.finance_disbursements d
    where d.cash_account_id=a.id and d.status='pending_approval'
  ) p on true
  where a.is_active and a.is_cash_account and a.account_type='asset' and s.singleton=true
  order by a.account_code;
end;
$function$;
revoke all on function public.finance_cash_available_balances() from public,anon;
grant execute on function public.finance_cash_available_balances() to authenticated,service_role;

create or replace function public.request_agent_commission_payout(
  _currency text,
  _amount numeric
)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $function$
declare
  v_agent_id uuid;
  v_available numeric(20,2);
  v_id uuid;
begin
  if auth.uid() is null then raise exception 'Authentication required.'; end if;
  if _currency is null or _currency !~ '^[A-Z]{3}$' then
    raise exception 'A valid three-letter currency is required.';
  end if;
  if _amount is null or _amount <= 0 or _amount <> round(_amount, 2) then
    raise exception 'Payout amount must be positive with no more than two decimal places.';
  end if;

  select a.id into v_agent_id
  from public.agents a
  join public.profiles p on p.id = a.user_id and p.status = 'active'
  where a.user_id = auth.uid() and lower(a.status) = 'active'
  for update of a;

  if v_agent_id is null then
    raise exception 'An active Kalexi agent account is required.';
  end if;

  select
    coalesce((select sum(net_payable) from public.agent_commission_ledger
      where agent_id = v_agent_id and currency = _currency and status = 'available'), 0)
    -
    coalesce((select sum(amount) from public.agent_commission_payouts
      where agent_id = v_agent_id and currency = _currency
        and status in ('requested','approved','paid')), 0)
  into v_available;

  if _amount > greatest(v_available, 0) then
    raise exception 'Requested payout exceeds your available commission balance.';
  end if;

  insert into public.agent_commission_payouts(agent_id, amount, currency, status)
  values (v_agent_id, _amount, _currency, 'requested')
  returning id into v_id;

  return v_id;
end;
$function$;

revoke all on function public.request_agent_commission_payout(text, numeric) from public, anon;
grant execute on function public.request_agent_commission_payout(text, numeric) to authenticated;
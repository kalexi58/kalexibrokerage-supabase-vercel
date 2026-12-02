-- Kalexi agent commissions and private agent messaging repair.
-- Payouts are created only against available, verified commission ledger balances.

create table if not exists public.agent_commission_payouts (
  id uuid primary key default gen_random_uuid(),
  agent_id uuid not null references public.agents(id) on delete restrict,
  amount numeric(20,2) not null check (amount > 0),
  currency text not null default 'UGX' check (currency ~ '^[A-Z]{3}$'),
  status text not null default 'requested'
    check (status in ('requested','approved','paid','rejected')),
  processed_by uuid references auth.users(id) on delete set null,
  processed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists agent_commission_payouts_agent_created_idx
  on public.agent_commission_payouts(agent_id, created_at desc);
create index if not exists agent_commission_payouts_status_idx
  on public.agent_commission_payouts(status, created_at desc);

alter table public.agent_commission_payouts enable row level security;
revoke all on table public.agent_commission_payouts from public, anon, authenticated;
grant all on table public.agent_commission_payouts to service_role;

alter table public.agent_messages enable row level security;
drop policy if exists maintenance_access_gate on public.agent_messages;
revoke all on table public.agent_messages from public, anon, authenticated;
grant all on table public.agent_messages to service_role;

create or replace function public.create_agent_commission(
  _agent_id uuid,
  _fee_transaction_id uuid,
  _agreement_reference text,
  _withholding_tax numeric default 0
)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $function$
declare
  v_agent public.agents%rowtype;
  v_fee public.transactions%rowtype;
  v_client public.clients%rowtype;
  v_gross numeric(20,2);
  v_net numeric(20,2);
  v_id uuid;
begin
  if auth.uid() is null then raise exception 'Authentication required.'; end if;
  if not public.has_permission(auth.uid(), 'finance.create') then
    raise exception 'Forbidden: finance.create permission is required.';
  end if;
  if _withholding_tax is null or _withholding_tax < 0 then
    raise exception 'Withholding tax must be zero or greater.';
  end if;
  if _agreement_reference is null or length(btrim(_agreement_reference)) < 3 then
    raise exception 'A valid agreement reference is required.';
  end if;

  select * into v_agent from public.agents where id = _agent_id for update;
  if not found or lower(v_agent.status) <> 'active' then raise exception 'An active agent is required.'; end if;
  if v_agent.commission_rate is null or v_agent.commission_rate <= 0 or v_agent.commission_rate > 100 then
    raise exception 'The agent commission rate is invalid.';
  end if;

  select * into v_fee from public.transactions where id = _fee_transaction_id for update;
  if not found then raise exception 'Fee receipt not found.'; end if;
  if v_fee.archived_at is not null then raise exception 'Archived receipts are not eligible.'; end if;
  if v_fee.status <> 'cleared' then raise exception 'The brokerage-fee receipt must be cleared first.'; end if;
  if v_fee.purpose <> 'KALEXI_BROKERAGE_FEE_RECEIPT' then raise exception 'This is not a Kalexi brokerage-fee receipt.'; end if;
  if nullif(btrim(v_fee.payment_reference), '') is null then raise exception 'A payment reference is required.'; end if;
  if v_fee.client_id is null then raise exception 'The fee receipt must be linked to a referred client.'; end if;

  select * into v_client from public.clients where id = v_fee.client_id;
  if not found or v_client.agent_id is distinct from v_agent.id then
    raise exception 'The receipt client is not assigned to this agent.';
  end if;

  v_gross := round(v_fee.amount * v_agent.commission_rate / 100, 2);
  if _withholding_tax > v_gross then raise exception 'Withholding tax cannot exceed gross commission.'; end if;
  v_net := v_gross - _withholding_tax;

  insert into public.agent_commission_ledger (
    agent_id, client_id, deal_id, fee_transaction_id, currency,
    eligible_fee_amount, commission_rate, gross_commission, withholding_tax,
    net_payable, agreement_reference, calculation_notes, status, created_by
  ) values (
    v_agent.id, v_fee.client_id, v_fee.deal_id, v_fee.id, v_fee.currency,
    v_fee.amount, v_agent.commission_rate, v_gross, _withholding_tax, v_net,
    btrim(_agreement_reference), 'Calculated from a cleared Kalexi brokerage-fee receipt.',
    'available', auth.uid()
  )
  on conflict (fee_transaction_id, agent_id) do nothing
  returning id into v_id;

  if v_id is null then raise exception 'A commission already exists for this agent and fee receipt.'; end if;
  return v_id;
end;
$function$;

create or replace function public.request_agent_commission_payout(_currency text, _amount numeric)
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
  if _currency is null or _currency !~ '^[A-Z]{3}$' then raise exception 'A valid three-letter currency is required.'; end if;
  if _amount is null or _amount <= 0 or _amount <> round(_amount, 2) then
    raise exception 'Payout amount must be positive with no more than two decimal places.';
  end if;

  select id into v_agent_id from public.agents
  where user_id = auth.uid() and lower(status) = 'active' for update;
  if v_agent_id is null then raise exception 'An active agent account is required.'; end if;

  select
    coalesce((select sum(net_payable) from public.agent_commission_ledger
      where agent_id = v_agent_id and currency = _currency and status = 'available'), 0)
    - coalesce((select sum(amount) from public.agent_commission_payouts
      where agent_id = v_agent_id and currency = _currency
        and status in ('requested','approved','paid')), 0)
  into v_available;

  if _amount > greatest(v_available, 0) then raise exception 'Requested payout exceeds your available commission balance.'; end if;

  insert into public.agent_commission_payouts(agent_id, amount, currency, status)
  values (v_agent_id, _amount, _currency, 'requested')
  returning id into v_id;
  return v_id;
end;
$function$;

create or replace function public.set_agent_commission_payout_status(_payout_id uuid, _next_status text)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $function$
declare
  v_payout public.agent_commission_payouts%rowtype;
begin
  if auth.uid() is null then raise exception 'Authentication required.'; end if;
  if not public.has_permission(auth.uid(), 'finance.approve') then
    raise exception 'Forbidden: finance.approve permission is required.';
  end if;
  if _next_status not in ('approved','paid','rejected') then raise exception 'Unsupported payout status.'; end if;

  select * into v_payout from public.agent_commission_payouts where id = _payout_id for update;
  if not found then raise exception 'Commission payout not found.'; end if;
  if v_payout.status = 'requested' and _next_status not in ('approved','rejected') then
    raise exception 'A requested payout can only be approved or rejected.';
  end if;
  if v_payout.status = 'approved' and _next_status not in ('paid','rejected') then
    raise exception 'An approved payout can only be paid or rejected.';
  end if;
  if v_payout.status not in ('requested','approved') then raise exception 'This payout has already been processed.'; end if;

  update public.agent_commission_payouts
  set status = _next_status, processed_by = auth.uid(), processed_at = now(), updated_at = now()
  where id = _payout_id;
  return _payout_id;
end;
$function$;

revoke all on function public.create_agent_commission(uuid, uuid, text, numeric) from public, anon;
revoke all on function public.request_agent_commission_payout(text, numeric) from public, anon;
revoke all on function public.set_agent_commission_payout_status(uuid, text) from public, anon;
grant execute on function public.create_agent_commission(uuid, uuid, text, numeric) to authenticated;
grant execute on function public.request_agent_commission_payout(text, numeric) to authenticated;
grant execute on function public.set_agent_commission_payout_status(uuid, text) to authenticated;

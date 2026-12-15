-- Allow finance configurators to remove unused non-system accounts.
-- Foreign keys continue to protect accounts referenced by journals or registers.
drop policy if exists finance_accounts_configure_delete on public.finance_accounts;
create policy finance_accounts_configure_delete
on public.finance_accounts
for delete
to authenticated
using (
  public.has_permission(auth.uid(),'finance.configure')
  and not is_system
  and public.maintenance_access_allowed()
);

-- Preserve the existing disbursement workflow while allowing the operator to
-- select the actual cash/bank account and preventing use of unavailable funds.
drop function if exists public.create_finance_disbursement(text,text,text,numeric,text,text,text,date,uuid,uuid);
drop function if exists public.create_finance_disbursement(text,text,text,numeric,text,text,text,date,uuid,uuid,uuid);
create function public.create_finance_disbursement(
  _category text, _payee_name text, _description text, _amount numeric, _currency text,
  _payment_method text, _payment_reference text, _paid_on date,
  _expense_account_id uuid default null::uuid, _liability_id uuid default null::uuid,
  _funding_account_id uuid default null::uuid
) returns public.finance_disbursements
language plpgsql security definer set search_path=public
as $function$
declare
  v_actor uuid:=auth.uid();
  v_base_currency text;
  v_cash_account uuid;
  v_debit_account uuid;
  v_account_type text;
  v_pending_liability_payment numeric(14,2);
  v_available_cash numeric(14,2);
  v_pending_cash numeric(14,2);
  v_liability public.finance_liability_register%rowtype;
  v_payment public.finance_disbursements%rowtype;
  v_journal public.finance_journal_entries%rowtype;
  v_lines jsonb;
begin
  if v_actor is null or not public.has_permission(v_actor,'finance.payments.manage')
    or not public.has_permission(v_actor,'finance.create') then
    raise exception 'Finance payment management and journal creation permissions are required.';
  end if;
  if not public.maintenance_access_allowed() then raise exception 'Finance payments are unavailable during maintenance.'; end if;
  if _category not in ('goods','fine','rent','utilities','professional_services','travel','other','liability_settlement') then
    raise exception 'Select a valid payment category.';
  end if;
  if char_length(btrim(coalesce(_payee_name,''))) not between 2 and 160
    or char_length(btrim(coalesce(_description,''))) not between 3 and 500 then
    raise exception 'Enter a valid payee and payment description.';
  end if;
  if _amount is null or _amount<=0 or _amount<>round(_amount,2) then raise exception 'Payment amount must be positive and rounded to two decimals.'; end if;
  if upper(coalesce(_currency,'')) !~ '^[A-Z]{3}$' then raise exception 'Enter a valid three-letter currency code.'; end if;
  if _payment_method not in ('bank_transfer','mobile_money','cash','cheque','card','other')
    or char_length(btrim(coalesce(_payment_reference,'')))<3 or _paid_on is null then
    raise exception 'Payment method, payment date and reference are required.';
  end if;
  select base_currency into v_base_currency from public.finance_settings where singleton=true;
  if upper(_currency)<>v_base_currency then
    raise exception 'Record this disbursement in the finance base currency (%). Foreign-currency settlement requires a verified exchange-rate workflow.',v_base_currency;
  end if;
  if _funding_account_id is not null then
    select id into v_cash_account from public.finance_accounts
      where id=_funding_account_id and is_active and is_cash_account and account_type='asset';
    if v_cash_account is null then raise exception 'Choose an active cash or bank funding account.'; end if;
  else
    select id into v_cash_account from public.finance_accounts
      where is_active and is_cash_account and account_type='asset' order by account_code limit 1;
  end if;
  if v_cash_account is null then raise exception 'An active cash or bank account must be configured.'; end if;

  select coalesce(sum(l.base_debit-l.base_credit),0) into v_available_cash
    from public.finance_journal_lines l
    join public.finance_journal_entries e on e.id=l.journal_id and e.status='posted'
    where l.account_id=v_cash_account;
  select coalesce(sum(amount),0) into v_pending_cash
    from public.finance_disbursements
    where cash_account_id=v_cash_account and status='pending_approval';
  if _amount > v_available_cash-v_pending_cash then
    raise exception 'Insufficient available funds in the selected account. Available after pending payments: % %.',round(v_available_cash-v_pending_cash,2),v_base_currency;
  end if;

  if _category='liability_settlement' then
    if _liability_id is null or _expense_account_id is not null then raise exception 'Choose the liability being settled.'; end if;
    select * into v_liability from public.finance_liability_register where id=_liability_id and status in ('active','partially_paid') for update;
    if not found then raise exception 'The selected liability is not available for settlement.'; end if;
    select coalesce(sum(amount),0) into v_pending_liability_payment from public.finance_disbursements
      where liability_id=_liability_id and status='pending_approval';
    if _amount>v_liability.original_amount-v_liability.amount_paid-v_pending_liability_payment then
      raise exception 'Payment exceeds the available liability balance after pending settlements of %.',v_pending_liability_payment;
    end if;
    v_debit_account:=v_liability.liability_account_id;
  else
    if _expense_account_id is null or _liability_id is not null then raise exception 'Choose an expense account for this payment.'; end if;
    select id,account_type into v_debit_account,v_account_type from public.finance_accounts where id=_expense_account_id and is_active;
    if not found or v_account_type<>'expense' then raise exception 'Choose an active expense account.'; end if;
  end if;
  insert into public.finance_disbursements(
    category,payee_name,description,amount,currency,payment_method,payment_reference,paid_on,
    expense_account_id,cash_account_id,liability_id,created_by
  ) values (
    _category,btrim(_payee_name),btrim(_description),_amount,v_base_currency,_payment_method,
    btrim(_payment_reference),_paid_on,_expense_account_id,v_cash_account,_liability_id,v_actor
  ) returning * into v_payment;
  v_lines:=jsonb_build_array(
    jsonb_build_object('account_id',v_debit_account,'currency',v_base_currency,'debit',_amount,'credit',0,'exchange_rate',1),
    jsonb_build_object('account_id',v_cash_account,'currency',v_base_currency,'debit',0,'credit',_amount,'exchange_rate',1)
  );
  v_journal:=public.create_finance_journal(_paid_on,'Outgoing payment '||v_payment.payment_ref||' - '||v_payment.payee_name,
    v_lines,'disbursement:'||v_payment.id::text,'disbursement',v_payment.id);
  update public.finance_disbursements set journal_entry_id=v_journal.id where id=v_payment.id returning * into v_payment;
  insert into public.audit_logs(actor_id,actor_email,action,entity_type,entity_id,new_value)
  select v_actor,p.email,'finance.disbursement.submitted','finance_disbursements',v_payment.id::text,
    jsonb_build_object('payment_ref',v_payment.payment_ref,'category',v_payment.category,'payee',v_payment.payee_name,
      'amount',v_payment.amount,'currency',v_payment.currency,'journal_ref',v_journal.journal_ref,'funding_account_id',v_cash_account)
  from public.profiles p where p.id=v_actor;
  return v_payment;
end;
$function$;
revoke all on function public.create_finance_disbursement(text,text,text,numeric,text,text,text,date,uuid,uuid,uuid) from public, anon;
grant execute on function public.create_finance_disbursement(text,text,text,numeric,text,text,text,date,uuid,uuid,uuid) to authenticated, service_role;

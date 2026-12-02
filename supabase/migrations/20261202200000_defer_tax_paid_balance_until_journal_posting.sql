-- Defer tax obligation paid totals until the associated journal is approved.
alter table public.tax_obligation_payments add column if not exists status text not null default 'posted';
alter table public.tax_obligation_payments drop constraint if exists tax_obligation_payments_status_check;
alter table public.tax_obligation_payments add constraint tax_obligation_payments_status_check
 check (status in ('pending_approval','posted','rejected','reversed'));

CREATE OR REPLACE FUNCTION public.sync_finance_register_journal_status()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  if new.status is distinct from old.status then
    update public.finance_disbursements
      set status=case when new.status='posted' then 'posted' when new.status='rejected' then 'rejected' else status end
      where journal_entry_id=new.id and status='pending_approval';
    update public.finance_asset_register
      set status=case when new.status='posted' then 'active' when new.status='rejected' then 'rejected' else status end
      where journal_entry_id=new.id and status='pending_approval';
    update public.finance_liability_register
      set status=case when new.status='posted' then 'active' when new.status='rejected' then 'rejected' else status end
      where journal_entry_id=new.id and status='pending_approval';

    update public.tax_obligation_payments
      set status=case when new.status='posted' then 'posted' when new.status='rejected' then 'rejected' else status end
      where journal_entry_id=new.id and status='pending_approval';

    if new.status='posted' and old.status<>'posted' then
      update public.finance_liability_register l
        set amount_paid=least(l.original_amount,l.amount_paid+d.amount),
            status=case when l.amount_paid+d.amount>=l.original_amount then 'paid' else 'partially_paid' end
      from public.finance_disbursements d
      where d.journal_entry_id=new.id and d.liability_id=l.id and d.status='posted';

      update public.tax_obligations o
        set amount_paid=least(o.amount,o.amount_paid+p.amount),
            status=case when o.amount_paid+p.amount>=o.amount then 'paid' else 'partially_paid' end,
            updated_at=now()
      from public.tax_obligation_payments p
      where p.journal_entry_id=new.id and p.obligation_id=o.id and p.status='posted';
    end if;

    if new.status='posted' and new.source_type='reversal' and new.source_id is not null then
      update public.tax_obligations o
        set amount_paid=greatest(o.amount_paid-p.amount,0),
            status=case
              when greatest(o.amount_paid-p.amount,0)=0 then 'outstanding'
              else 'partially_paid'
            end,
            updated_at=now()
      from public.tax_obligation_payments p
      where p.journal_entry_id=new.source_id and p.obligation_id=o.id and p.status='posted';

      update public.tax_obligation_payments
        set status='reversed'
        where journal_entry_id=new.source_id and status='posted';
    end if;
  end if;
  return new;
end;
$function$


CREATE OR REPLACE FUNCTION public.record_tax_obligation_payment(_obligation_id uuid, _amount numeric, _paid_on date, _payment_reference text)
 RETURNS tax_obligations
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_actor uuid:=auth.uid();
  v_obligation public.tax_obligations%rowtype;
  v_payment public.tax_obligation_payments%rowtype;
  v_remaining numeric(14,2);
  v_pending numeric(14,2);
  v_base_currency text;
  v_cash_account uuid;
  v_generic_tax_payable uuid;
  v_paye_payable uuid;
  v_employee_nssf_payable uuid;
  v_employer_nssf_payable uuid;
  v_employee_share numeric(14,2);
  v_employer_share numeric(14,2);
  v_journal public.finance_journal_entries%rowtype;
  v_fp text;
  v_email text;
begin
  if v_actor is null or not public.has_permission(v_actor,'finance.tax.manage') then
    raise exception 'Tax management permission is required.';
  end if;
  if not public.maintenance_access_allowed() then raise exception 'Tax payments are unavailable during maintenance.'; end if;
  if _amount is null or _amount<=0 or _amount<>round(_amount,2) then
    raise exception 'Enter a positive tax payment amount to two decimal places.';
  end if;
  if _paid_on is null or char_length(btrim(coalesce(_payment_reference,'')))<3 then
    raise exception 'Payment date and reference are required.';
  end if;
  select base_currency into v_base_currency from public.finance_settings where singleton=true;
  select * into v_obligation from public.tax_obligations where id=_obligation_id for update;
  if not found or v_obligation.status in ('paid','waived') then raise exception 'This tax obligation is not payable.'; end if;
  if v_obligation.currency<>v_base_currency then
    raise exception 'Record this tax payment in the Finance base currency. A verified FX settlement workflow is required for other currencies.';
  end if;
  select coalesce(sum(amount),0) into v_pending
    from public.tax_obligation_payments
    where obligation_id=_obligation_id and status='pending_approval';
  v_remaining:=v_obligation.amount-v_obligation.amount_paid-v_pending;
  if _amount>v_remaining then raise exception 'Payment exceeds the remaining tax balance after pending payments of %.',v_remaining; end if;

  insert into public.tax_obligation_payments(obligation_id,amount,paid_on,payment_reference,recorded_by,status)
  values(_obligation_id,_amount,_paid_on,btrim(_payment_reference),v_actor,'pending_approval')
  returning * into v_payment;

  select id into v_cash_account from public.finance_accounts where is_active and is_cash_account order by account_code limit 1;
  select id into v_generic_tax_payable from public.finance_accounts where account_code='2100' and is_active;
  select id into v_paye_payable from public.finance_accounts where account_code='2300' and is_active;
  select id into v_employee_nssf_payable from public.finance_accounts where account_code='2310' and is_active;
  select id into v_employer_nssf_payable from public.finance_accounts where account_code='2320' and is_active;
  if v_cash_account is null or v_generic_tax_payable is null then
    raise exception 'Cash and tax payable accounts must be configured before recording tax settlement.';
  end if;

  v_fp:=md5(jsonb_build_object('tax_payment_id',v_payment.id,'amount',v_payment.amount,
    'currency',v_obligation.currency,'reference',v_payment.payment_reference)::text);
  insert into public.finance_journal_entries(
    entry_date,description,status,source_key,source_type,source_id,request_fingerprint,
    base_currency,base_total,created_by
  ) values (
    v_payment.paid_on,'Tax settlement '||v_obligation.obligation_ref||' / '||v_payment.payment_reference,
    'pending_approval','tax-payment:'||v_payment.id::text,'tax_payment',v_payment.id,
    v_fp,v_base_currency,v_payment.amount,v_actor
  ) returning * into v_journal;

  if upper(v_obligation.obligation_type)='PAYE' then
    if v_paye_payable is null then raise exception 'PAYE payable account is not configured.'; end if;
    insert into public.finance_journal_lines(journal_id,line_number,account_id,description,currency,debit,credit,exchange_rate,base_debit,base_credit)
    values
      (v_journal.id,1,v_paye_payable,'PAYE liability settlement',v_base_currency,v_payment.amount,0,1,v_payment.amount,0),
      (v_journal.id,2,v_cash_account,'Confirmed PAYE remittance',v_base_currency,0,v_payment.amount,1,0,v_payment.amount);
  elsif upper(v_obligation.obligation_type)='NSSF'
    and coalesce((v_obligation.breakdown->>'employee_contribution')::numeric,0)
       +coalesce((v_obligation.breakdown->>'employer_contribution')::numeric,0)>0 then
    if v_employee_nssf_payable is null or v_employer_nssf_payable is null then
      raise exception 'Employee and employer NSSF payable accounts are not configured.';
    end if;
    v_employee_share:=round(_amount*
      coalesce((v_obligation.breakdown->>'employee_contribution')::numeric,0)/
      (coalesce((v_obligation.breakdown->>'employee_contribution')::numeric,0)+coalesce((v_obligation.breakdown->>'employer_contribution')::numeric,0)),2);
    v_employer_share:=_amount-v_employee_share;
    if v_employee_share>0 then
      insert into public.finance_journal_lines(journal_id,line_number,account_id,description,currency,debit,credit,exchange_rate,base_debit,base_credit)
      values(v_journal.id,1,v_employee_nssf_payable,'Employee NSSF liability settlement',v_base_currency,v_employee_share,0,1,v_employee_share,0);
    end if;
    if v_employer_share>0 then
      insert into public.finance_journal_lines(journal_id,line_number,account_id,description,currency,debit,credit,exchange_rate,base_debit,base_credit)
      values(v_journal.id,2,v_employer_nssf_payable,'Employer NSSF liability settlement',v_base_currency,v_employer_share,0,1,v_employer_share,0);
    end if;
    insert into public.finance_journal_lines(journal_id,line_number,account_id,description,currency,debit,credit,exchange_rate,base_debit,base_credit)
    values(v_journal.id,3,v_cash_account,'Confirmed NSSF remittance',v_base_currency,0,_amount,1,0,_amount);
  else
    insert into public.finance_journal_lines(journal_id,line_number,account_id,description,currency,debit,credit,exchange_rate,base_debit,base_credit)
    values
      (v_journal.id,1,v_generic_tax_payable,'Tax liability settlement',v_base_currency,v_payment.amount,0,1,v_payment.amount,0),
      (v_journal.id,2,v_cash_account,'Confirmed tax remittance',v_base_currency,0,v_payment.amount,1,0,v_payment.amount);
  end if;

  update public.tax_obligation_payments set journal_entry_id=v_journal.id where id=v_payment.id;
  select email into v_email from public.profiles where id=v_actor;
  insert into public.audit_logs(actor_id,actor_email,action,entity_type,entity_id,new_value)
  values(v_actor,v_email,'tax.obligation.payment_submitted','tax_obligations',v_obligation.id::text,
    jsonb_build_object('amount',_amount,'recorded_amount_paid',v_obligation.amount_paid,
      'pending_amount',v_pending+_amount,'status',v_obligation.status,
      'payment_reference',_payment_reference,'journal_ref',v_journal.journal_ref,'journal_status',v_journal.status));
  return v_obligation;
end;
$function$


revoke all on function public.record_tax_obligation_payment(uuid,numeric,date,text) from public,anon;
grant execute on function public.record_tax_obligation_payment(uuid,numeric,date,text) to authenticated,service_role;
comment on column public.tax_obligation_payments.status is
'Payment is counted against tax_obligations.amount_paid only after its linked journal is independently posted.';

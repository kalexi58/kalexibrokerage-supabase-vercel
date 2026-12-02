-- Recognize manual tax liabilities in the ledger and link payroll tax obligations to their accrual journal.
alter table public.tax_obligations
  add column if not exists liability_account_id uuid references public.finance_accounts(id) on delete restrict,
  add column if not exists counter_account_id uuid references public.finance_accounts(id) on delete restrict;
alter table public.tax_obligations drop constraint if exists tax_obligations_status_check;
alter table public.tax_obligations add constraint tax_obligations_status_check
  check (status in ('pending_approval','outstanding','partially_paid','paid','waived','cancelled'));

CREATE OR REPLACE FUNCTION public.sync_finance_register_journal_status()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
 v_batch_id uuid; v_paid integer; v_failed integer; v_pending integer; v_total integer;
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

  if new.status='posted' and new.source_type='payroll_payment' and new.source_id is not null then
    update public.finance_payment_batch_items set status='paid',failure_reason=null
      where id=new.source_id and status='processing' returning batch_id into v_batch_id;
    if v_batch_id is not null then
      select count(*) filter(where status='paid'),count(*) filter(where status='failed'),
             count(*) filter(where status in ('queued','processing')),count(*)
        into v_paid,v_failed,v_pending,v_total from public.finance_payment_batch_items where batch_id=v_batch_id;
      update public.finance_payment_batches set status=
        case when v_pending>0 then case when v_paid>0 then 'partially_paid' else 'processing' end
             when v_failed=0 then 'paid' when v_paid=0 then 'failed' else 'partially_paid' end,
        updated_at=now() where id=v_batch_id;
      if v_paid=v_total and v_failed=0 and v_pending=0 then
        update public.payroll_runs r set status='paid',updated_at=now()
        from public.finance_payment_batches b where b.id=v_batch_id and b.source_payroll_run_id=r.id and r.status='approved';
      end if;
    end if;
  elsif new.status='rejected' and new.source_type='payroll_payment' and new.source_id is not null then
    update public.finance_payment_batch_items
      set status='failed',failure_reason=coalesce(nullif(new.review_note,''),'Payroll settlement journal was rejected.')
      where id=new.source_id and status='processing' returning batch_id into v_batch_id;
    if v_batch_id is not null then
      select count(*) filter(where status='paid'),count(*) filter(where status='failed'),
             count(*) filter(where status in ('queued','processing')),count(*)
        into v_paid,v_failed,v_pending,v_total from public.finance_payment_batch_items where batch_id=v_batch_id;
      update public.finance_payment_batches set status=
        case when v_pending>0 then case when v_paid>0 then 'partially_paid' else 'processing' end
             when v_failed=0 then 'paid' when v_paid=0 then 'failed' else 'partially_paid' end,
        updated_at=now() where id=v_batch_id;
    end if;
  end if;

  if new.status='rejected' and new.source_type='payroll' and new.source_id is not null then
    update public.payroll_runs set status='rejected',updated_at=now()
      where id=new.source_id and journal_entry_id=new.id and status='approved';
    update public.tax_obligations set status='cancelled',updated_at=now()
      where recognition_journal_entry_id=new.id and status in ('pending_approval','outstanding') and amount_paid=0;
  end if;

  if new.status='posted' and new.source_type in ('payroll','tax_obligation') and new.source_id is not null then
    update public.tax_obligations set status='outstanding',updated_at=now()
      where recognition_journal_entry_id=new.id and status='pending_approval';
  end if;
  if new.status='rejected' and new.source_type='tax_obligation' and new.source_id is not null then
    update public.tax_obligations set status='cancelled',updated_at=now()
      where recognition_journal_entry_id=new.id and status='pending_approval' and amount_paid=0;
  end if;
  return new;
end;
$function$
;
CREATE OR REPLACE FUNCTION public.review_payroll_run(_run_id uuid, _decision text, _note text DEFAULT NULL::text)
 RETURNS payroll_runs
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_actor uuid:=auth.uid();
  v_run public.payroll_runs%ROWTYPE;
  v_entry public.finance_journal_entries%ROWTYPE;
  v_fingerprint text;
  v_base_total numeric(14,2);
  v_debits numeric(14,2);
  v_credits numeric(14,2);
  v_salary_expense uuid;
  v_employer_nssf_expense uuid;
  v_net_payable uuid;
  v_paye_payable uuid;
  v_employee_nssf_payable uuid;
  v_employer_nssf_payable uuid;
  v_other_deductions_payable uuid;
  v_due_date date;
  v_email text;
BEGIN
  IF v_actor IS NULL OR NOT public.has_permission(v_actor,'finance.payroll.approve') THEN
    RAISE EXCEPTION 'Payroll approval permission is required.';
  END IF;
  IF _decision NOT IN ('approved','rejected') THEN RAISE EXCEPTION 'Choose approve or reject.'; END IF;
  IF _decision='rejected' AND char_length(btrim(coalesce(_note,'')))<3 THEN RAISE EXCEPTION 'A reason is required when rejecting payroll.'; END IF;
  SELECT * INTO v_run FROM public.payroll_runs WHERE id=_run_id AND status='submitted' FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'This payroll run is no longer awaiting review.'; END IF;
  IF v_run.created_by=v_actor THEN RAISE EXCEPTION 'The payroll preparer cannot approve their own payroll run.'; END IF;
  IF _decision='rejected' THEN
    UPDATE public.payroll_runs SET status='rejected',notes=nullif(btrim(_note),''),reviewed_by=v_actor,reviewed_at=now()
    WHERE id=_run_id RETURNING * INTO v_run;
  ELSE
    SELECT id INTO v_salary_expense FROM public.finance_accounts WHERE account_code='5100' AND is_active;
    SELECT id INTO v_employer_nssf_expense FROM public.finance_accounts WHERE account_code='5110' AND is_active;
    SELECT id INTO v_net_payable FROM public.finance_accounts WHERE account_code='2210' AND is_active;
    SELECT id INTO v_paye_payable FROM public.finance_accounts WHERE account_code='2300' AND is_active;
    SELECT id INTO v_employee_nssf_payable FROM public.finance_accounts WHERE account_code='2310' AND is_active;
    SELECT id INTO v_employer_nssf_payable FROM public.finance_accounts WHERE account_code='2320' AND is_active;
    SELECT id INTO v_other_deductions_payable FROM public.finance_accounts WHERE account_code='2330' AND is_active;
    IF v_salary_expense IS NULL OR v_employer_nssf_expense IS NULL OR v_net_payable IS NULL
      OR v_paye_payable IS NULL OR v_employee_nssf_payable IS NULL OR v_employer_nssf_payable IS NULL
      OR v_other_deductions_payable IS NULL THEN
      RAISE EXCEPTION 'Payroll chart-of-account mappings are incomplete.';
    END IF;
    v_base_total:=v_run.gross_total+v_run.employer_nssf_total;
    v_debits:=v_base_total;
    v_credits:=v_run.net_total+v_run.paye_total+v_run.employee_nssf_total+v_run.employer_nssf_total+v_run.other_deductions_total;
    IF v_base_total<=0 OR v_debits<>v_credits THEN
      RAISE EXCEPTION 'Payroll journal is not balanced. Debits: %, credits: %.',v_debits,v_credits;
    END IF;
    v_fingerprint:=md5(jsonb_build_object('run_id',v_run.id,'gross',v_run.gross_total,
      'paye',v_run.paye_total,'employee_nssf',v_run.employee_nssf_total,
      'employer_nssf',v_run.employer_nssf_total,'other_deductions',v_run.other_deductions_total,
      'net',v_run.net_total)::text);
    INSERT INTO public.finance_journal_entries(
      entry_date,description,status,source_key,source_type,source_id,request_fingerprint,
      base_currency,base_total,review_note,created_by
    ) VALUES (
      v_run.period_end,'Payroll accrual '||v_run.run_ref,'pending_approval',
      'payroll:'||v_run.id::text,'payroll',v_run.id,v_fingerprint,
      v_run.currency,v_base_total,null,v_actor
    ) ON CONFLICT(source_key) DO NOTHING RETURNING * INTO v_entry;
    IF NOT FOUND THEN
      SELECT * INTO v_entry FROM public.finance_journal_entries WHERE source_key='payroll:'||v_run.id::text;
      IF NOT FOUND OR v_entry.request_fingerprint IS DISTINCT FROM v_fingerprint THEN
        RAISE EXCEPTION 'A different journal is already linked to this payroll run.';
      END IF;
    ELSE
      INSERT INTO public.finance_journal_lines(journal_id,line_number,account_id,description,currency,debit,credit,exchange_rate,base_debit,base_credit)
      VALUES
        (v_entry.id,1,v_salary_expense,'Gross salaries '||v_run.run_ref,v_run.currency,v_run.gross_total,0,1,v_run.gross_total,0);
      IF v_run.employer_nssf_total>0 THEN
        INSERT INTO public.finance_journal_lines(journal_id,line_number,account_id,description,currency,debit,credit,exchange_rate,base_debit,base_credit)
        VALUES (v_entry.id,2,v_employer_nssf_expense,'Employer NSSF '||v_run.run_ref,v_run.currency,v_run.employer_nssf_total,0,1,v_run.employer_nssf_total,0);
      END IF;
      IF v_run.net_total>0 THEN
        INSERT INTO public.finance_journal_lines(journal_id,line_number,account_id,description,currency,debit,credit,exchange_rate,base_debit,base_credit)
        VALUES (v_entry.id,3,v_net_payable,'Net salaries payable '||v_run.run_ref,v_run.currency,0,v_run.net_total,1,0,v_run.net_total);
      END IF;
      IF v_run.paye_total>0 THEN
        INSERT INTO public.finance_journal_lines(journal_id,line_number,account_id,description,currency,debit,credit,exchange_rate,base_debit,base_credit)
        VALUES (v_entry.id,4,v_paye_payable,'PAYE payable '||v_run.run_ref,v_run.currency,0,v_run.paye_total,1,0,v_run.paye_total);
      END IF;
      IF v_run.employee_nssf_total>0 THEN
        INSERT INTO public.finance_journal_lines(journal_id,line_number,account_id,description,currency,debit,credit,exchange_rate,base_debit,base_credit)
        VALUES (v_entry.id,5,v_employee_nssf_payable,'Employee NSSF payable '||v_run.run_ref,v_run.currency,0,v_run.employee_nssf_total,1,0,v_run.employee_nssf_total);
      END IF;
      IF v_run.employer_nssf_total>0 THEN
        INSERT INTO public.finance_journal_lines(journal_id,line_number,account_id,description,currency,debit,credit,exchange_rate,base_debit,base_credit)
        VALUES (v_entry.id,6,v_employer_nssf_payable,'Employer NSSF payable '||v_run.run_ref,v_run.currency,0,v_run.employer_nssf_total,1,0,v_run.employer_nssf_total);
      END IF;
      IF v_run.other_deductions_total>0 THEN
        INSERT INTO public.finance_journal_lines(journal_id,line_number,account_id,description,currency,debit,credit,exchange_rate,base_debit,base_credit)
        VALUES (v_entry.id,7,v_other_deductions_payable,'Other payroll deductions '||v_run.run_ref,v_run.currency,0,v_run.other_deductions_total,1,0,v_run.other_deductions_total);
      END IF;
      SELECT email INTO v_email FROM public.profiles WHERE id=v_actor;
      INSERT INTO public.audit_logs(actor_id,actor_email,action,entity_type,entity_id,new_value)
      VALUES(v_actor,v_email,'payroll.journal.submitted','finance_journal_entries',v_entry.id::text,
        jsonb_build_object('run_ref',v_run.run_ref,'journal_ref',v_entry.journal_ref,'status','pending_approval','debits',v_debits,'credits',v_credits));
    END IF;
    UPDATE public.payroll_runs SET status='approved',journal_entry_id=v_entry.id,reviewed_by=v_actor,reviewed_at=now()
    WHERE id=_run_id RETURNING * INTO v_run;
    v_due_date:=(date_trunc('month',v_run.period_end)+interval '1 month' + interval '14 days')::date;
    IF v_run.paye_total>0 THEN
      INSERT INTO public.tax_obligations(obligation_type,period_start,period_end,due_on,currency,amount,
        source_payroll_run_id,recognition_journal_entry_id,breakdown,status,created_by)
      VALUES('PAYE',v_run.period_start,v_run.period_end,v_due_date,v_run.currency,v_run.paye_total,
        v_run.id,v_entry.id,jsonb_build_object('source','payroll','employee_count',v_run.employee_count),'pending_approval',v_actor)
      ON CONFLICT(source_payroll_run_id,obligation_type) WHERE source_payroll_run_id IS NOT NULL DO NOTHING;
    END IF;
    IF v_run.employee_nssf_total+v_run.employer_nssf_total>0 THEN
      INSERT INTO public.tax_obligations(obligation_type,period_start,period_end,due_on,currency,amount,
        source_payroll_run_id,recognition_journal_entry_id,breakdown,status,created_by)
      VALUES('NSSF',v_run.period_start,v_run.period_end,v_due_date,v_run.currency,
        v_run.employee_nssf_total+v_run.employer_nssf_total,v_run.id,v_entry.id,
        jsonb_build_object('employee_contribution',v_run.employee_nssf_total,'employer_contribution',v_run.employer_nssf_total),'pending_approval',v_actor)
      ON CONFLICT(source_payroll_run_id,obligation_type) WHERE source_payroll_run_id IS NOT NULL DO NOTHING;
    END IF;
  END IF;
  SELECT email INTO v_email FROM public.profiles WHERE id=v_actor;
  INSERT INTO public.audit_logs(actor_id,actor_email,action,entity_type,entity_id,previous_value,new_value)
  VALUES(v_actor,v_email,'payroll.run_'||_decision,'payroll_runs',v_run.id::text,
    jsonb_build_object('status','submitted'),jsonb_build_object('status',v_run.status,'run_ref',v_run.run_ref,'journal_entry_id',v_run.journal_entry_id));
  RETURN v_run;
END;
$function$
;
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
  v_recognition_status text;
  v_tax_liability_account uuid;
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
  if not found or v_obligation.status in ('paid','waived','cancelled','pending_approval') then raise exception 'This tax obligation is not payable until its recognition journal is posted.'; end if;
  if v_obligation.recognition_journal_entry_id is null then raise exception 'This tax obligation has no posted recognition journal.'; end if;
  select status into v_recognition_status from public.finance_journal_entries where id=v_obligation.recognition_journal_entry_id;
  if v_recognition_status is distinct from 'posted' then
    raise exception 'Tax cannot be settled until its recognition journal has been independently posted.';
  end if;
  v_tax_liability_account:=v_obligation.liability_account_id;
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

  if v_tax_liability_account is not null then
    insert into public.finance_journal_lines(journal_id,line_number,account_id,description,currency,debit,credit,exchange_rate,base_debit,base_credit)
    values
      (v_journal.id,1,v_tax_liability_account,'Tax liability settlement',v_base_currency,v_payment.amount,0,1,v_payment.amount,0),
      (v_journal.id,2,v_cash_account,'Confirmed tax remittance',v_base_currency,0,v_payment.amount,1,0,v_payment.amount);
  elsif upper(v_obligation.obligation_type)='PAYE' then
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
;
CREATE OR REPLACE FUNCTION public.record_tax_obligation(_obligation_type text, _period_start date, _period_end date, _due_on date, _currency text, _amount numeric, _notes text, _liability_account_id uuid, _counter_account_id uuid)
 RETURNS tax_obligations
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_actor uuid:=auth.uid();
  v_base_currency text;
  v_liability_type text;
  v_counter_type text;
  v_obligation public.tax_obligations%rowtype;
  v_journal public.finance_journal_entries%rowtype;
  v_fingerprint text;
  v_email text;
BEGIN
  IF v_actor IS NULL OR NOT public.has_permission(v_actor,'finance.tax.manage')
    OR NOT public.has_permission(v_actor,'finance.create') THEN
    RAISE EXCEPTION 'Tax management and journal creation permissions are required.';
  END IF;
  IF NOT public.maintenance_access_allowed() THEN RAISE EXCEPTION 'Tax records are unavailable during maintenance.'; END IF;
  IF char_length(btrim(coalesce(_obligation_type,''))) NOT BETWEEN 2 AND 60 THEN
    RAISE EXCEPTION 'Enter a valid tax or statutory obligation type.';
  END IF;
  IF _period_start IS NULL OR _period_end IS NULL OR _period_end<_period_start OR _due_on IS NULL THEN
    RAISE EXCEPTION 'Tax period and due date are required.';
  END IF;
  IF _amount IS NULL OR _amount<=0 OR _amount<>round(_amount,2) THEN
    RAISE EXCEPTION 'Enter a positive obligation amount to two decimal places.';
  END IF;
  SELECT base_currency INTO v_base_currency FROM public.finance_settings WHERE singleton=true;
  IF upper(coalesce(_currency,''))<>v_base_currency THEN
    RAISE EXCEPTION 'Tax recognition must use the Finance base currency (%).',v_base_currency;
  END IF;
  SELECT account_type INTO v_liability_type FROM public.finance_accounts WHERE id=_liability_account_id AND is_active;
  SELECT account_type INTO v_counter_type FROM public.finance_accounts WHERE id=_counter_account_id AND is_active;
  IF v_liability_type IS DISTINCT FROM 'liability' OR v_counter_type NOT IN ('asset','expense','income') THEN
    RAISE EXCEPTION 'Choose an active tax payable liability account and an active asset, expense or income offset account.';
  END IF;

  INSERT INTO public.tax_obligations(
    obligation_type,period_start,period_end,due_on,currency,amount,notes,
    liability_account_id,counter_account_id,status,created_by
  ) VALUES (
    upper(btrim(_obligation_type)),_period_start,_period_end,_due_on,v_base_currency,_amount,
    nullif(btrim(coalesce(_notes,'')),''),_liability_account_id,_counter_account_id,'pending_approval',v_actor
  ) RETURNING * INTO v_obligation;

  v_fingerprint:=md5(jsonb_build_object('tax_obligation_id',v_obligation.id,'amount',_amount,
    'currency',v_base_currency,'liability_account_id',_liability_account_id,
    'counter_account_id',_counter_account_id)::text);
  INSERT INTO public.finance_journal_entries(
    entry_date,description,status,source_key,source_type,source_id,request_fingerprint,
    base_currency,base_total,created_by
  ) VALUES (
    _period_end,'Tax obligation accrual '||v_obligation.obligation_ref||' - '||v_obligation.obligation_type,
    'pending_approval','tax-obligation:'||v_obligation.id::text,'tax_obligation',v_obligation.id,
    v_fingerprint,v_base_currency,_amount,v_actor
  ) RETURNING * INTO v_journal;

  INSERT INTO public.finance_journal_lines(
    journal_id,line_number,account_id,description,currency,debit,credit,exchange_rate,base_debit,base_credit
  ) VALUES
    (v_journal.id,1,_counter_account_id,'Tax expense or offset '||v_obligation.obligation_ref,v_base_currency,_amount,0,1,_amount,0),
    (v_journal.id,2,_liability_account_id,'Tax payable '||v_obligation.obligation_ref,v_base_currency,0,_amount,1,0,_amount);

  UPDATE public.tax_obligations SET recognition_journal_entry_id=v_journal.id
    WHERE id=v_obligation.id RETURNING * INTO v_obligation;
  SELECT email INTO v_email FROM public.profiles WHERE id=v_actor;
  INSERT INTO public.audit_logs(actor_id,actor_email,action,entity_type,entity_id,new_value)
  VALUES(v_actor,v_email,'tax.obligation.created','tax_obligations',v_obligation.id::text,
    jsonb_build_object('type',v_obligation.obligation_type,'period_start',v_obligation.period_start,
      'period_end',v_obligation.period_end,'due_on',v_obligation.due_on,'currency',v_obligation.currency,
      'amount',v_obligation.amount,'recognition_journal_ref',v_journal.journal_ref,'status','pending_approval'));
  RETURN v_obligation;
END;
$function$
;

revoke all on function public.record_tax_obligation(text,date,date,date,text,numeric,text,uuid,uuid) from public,anon;
grant execute on function public.record_tax_obligation(text,date,date,date,text,numeric,text,uuid,uuid) to authenticated,service_role;
revoke all on function public.review_payroll_run(uuid,text,text) from public,anon;
grant execute on function public.review_payroll_run(uuid,text,text) to authenticated,service_role;
revoke all on function public.record_tax_obligation_payment(uuid,numeric,date,text) from public,anon;
grant execute on function public.record_tax_obligation_payment(uuid,numeric,date,text) to authenticated,service_role;

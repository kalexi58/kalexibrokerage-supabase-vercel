-- Do not mark payroll batches paid until their settlement journals are independently approved.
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
  return new;
end;
$function$
;
CREATE OR REPLACE FUNCTION public.record_finance_payment_batch_item_result(_item_id uuid, _result text, _provider_reference text DEFAULT NULL::text, _failure_reason text DEFAULT NULL::text)
 RETURNS finance_payment_batch_items
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_actor uuid:=auth.uid();
  v_item public.finance_payment_batch_items%ROWTYPE;
  v_batch public.finance_payment_batches%ROWTYPE;
  v_run public.payroll_runs%ROWTYPE;
  v_salary_payable uuid;
  v_cash_account uuid;
  v_journal public.finance_journal_entries%ROWTYPE;
  v_fp text;
  v_email text;
  v_remaining integer;
  v_paid integer;
  v_failed integer;
  v_pending integer;
  v_pending integer;
BEGIN
  IF v_actor IS NULL OR NOT public.has_permission(v_actor,'finance.payments.manage') THEN
    RAISE EXCEPTION 'Payment result recording permission is required.';
  END IF;
  IF _result NOT IN ('paid','failed') THEN RAISE EXCEPTION 'Payment result must be paid or failed.'; END IF;
  SELECT * INTO v_item FROM public.finance_payment_batch_items WHERE id=_item_id FOR UPDATE;
  IF NOT FOUND OR v_item.status NOT IN ('queued','processing') THEN RAISE EXCEPTION 'This payment item cannot be updated.'; END IF;
  SELECT * INTO v_batch FROM public.finance_payment_batches WHERE id=v_item.batch_id FOR UPDATE;
  IF NOT FOUND OR v_batch.status NOT IN ('exported','processing','partially_paid') THEN
    RAISE EXCEPTION 'The payment batch must be exported before settlement can be recorded.';
  END IF;
  IF _result='paid' THEN
    IF char_length(btrim(coalesce(_provider_reference,'')))<3 THEN
      RAISE EXCEPTION 'A bank or provider transaction reference is required for a successful payment.';
    END IF;
    IF v_item.payroll_item_id IS NULL OR v_batch.source_payroll_run_id IS NULL THEN
      RAISE EXCEPTION 'Automated settlement journals are currently available only for payroll batches.';
    END IF;
    SELECT * INTO v_run FROM public.payroll_runs WHERE id=v_batch.source_payroll_run_id;
    SELECT id INTO v_salary_payable FROM public.finance_accounts WHERE account_code='2210' AND is_active;
    SELECT id INTO v_cash_account FROM public.finance_accounts WHERE is_active AND is_cash_account ORDER BY account_code LIMIT 1;
    IF v_salary_payable IS NULL OR v_cash_account IS NULL THEN
      RAISE EXCEPTION 'Map the net salaries payable and cash accounts before recording payment settlement.';
    END IF;
    v_fp:=md5(jsonb_build_object('payment_item_id',v_item.id,'amount',v_item.amount,'currency',v_item.currency,'reference',btrim(_provider_reference))::text);
    INSERT INTO public.finance_journal_entries(
      entry_date,description,status,source_key,source_type,source_id,request_fingerprint,
      base_currency,base_total,created_by
    ) VALUES (
      current_date,'Payroll payment '||v_batch.batch_ref||' / '||v_item.payee_name,
      'pending_approval','payroll-payment:'||v_item.id::text,'payroll_payment',v_item.id,
      v_fp,v_item.currency,v_item.amount,v_actor
    ) ON CONFLICT(source_key) DO NOTHING RETURNING * INTO v_journal;
    IF NOT FOUND THEN
      SELECT * INTO v_journal FROM public.finance_journal_entries WHERE source_key='payroll-payment:'||v_item.id::text;
      IF NOT FOUND OR v_journal.request_fingerprint IS DISTINCT FROM v_fp THEN
        RAISE EXCEPTION 'A different payment journal is already linked to this item.';
      END IF;
    ELSE
      INSERT INTO public.finance_journal_lines(
        journal_id,line_number,account_id,description,currency,debit,credit,exchange_rate,base_debit,base_credit
      ) VALUES
        (v_journal.id,1,v_salary_payable,'Settle net salary payable',v_item.currency,v_item.amount,0,1,v_item.amount,0),
        (v_journal.id,2,v_cash_account,'Confirmed payroll cash payment',v_item.currency,0,v_item.amount,1,0,v_item.amount);
    END IF;
  ELSIF char_length(btrim(coalesce(_failure_reason,'')))<3 THEN
    RAISE EXCEPTION 'Enter a reason for a failed payment.';
  END IF;

  UPDATE public.finance_payment_batch_items SET
    status=CASE WHEN _result='paid' THEN 'processing' ELSE 'failed' END,
    provider_reference=CASE WHEN _result='paid' THEN btrim(_provider_reference) ELSE provider_reference END,
    failure_reason=CASE WHEN _result='failed' THEN btrim(_failure_reason) ELSE NULL END
  WHERE id=_item_id RETURNING * INTO v_item;

  SELECT count(*) FILTER(WHERE status='paid'),count(*) FILTER(WHERE status='failed'),
         count(*) FILTER(WHERE status IN ('queued','processing')),count(*)
    INTO v_paid,v_failed,v_pending,v_remaining
    FROM public.finance_payment_batch_items WHERE batch_id=v_batch.id;

  UPDATE public.finance_payment_batches SET status=
    CASE WHEN v_pending>0 THEN CASE WHEN v_paid>0 THEN 'partially_paid' ELSE 'processing' END
         WHEN v_failed=0 THEN 'paid' WHEN v_paid=0 THEN 'failed' ELSE 'partially_paid' END,
    updated_at=now() WHERE id=v_batch.id;

  SELECT email INTO v_email FROM public.profiles WHERE id=v_actor;
  INSERT INTO public.audit_logs(actor_id,actor_email,action,entity_type,entity_id,new_value)
  VALUES(v_actor,v_email,CASE WHEN _result='paid' THEN 'finance.payment_item.settlement_submitted' ELSE 'finance.payment_item.failed' END,'finance_payment_batch_items',v_item.id::text,
    jsonb_build_object('batch_ref',v_batch.batch_ref,'payee_name',v_item.payee_name,'amount',v_item.amount,
      'currency',v_item.currency,'provider_reference',v_item.provider_reference,'failure_reason',v_item.failure_reason));
  RETURN v_item;
END;
$function$
;
revoke all on function public.record_finance_payment_batch_item_result(uuid,text,text,text) from public,anon;
grant execute on function public.record_finance_payment_batch_item_result(uuid,text,text,text) to authenticated,service_role;

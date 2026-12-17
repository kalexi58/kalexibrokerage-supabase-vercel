BEGIN;
ALTER TABLE public.agent_redemption_receipts
  ADD COLUMN IF NOT EXISTS finance_payment_ref text;
CREATE OR REPLACE FUNCTION public.record_agent_redemption_payment(
 _redemption_id uuid,_transaction_id text,_recipient_name text,_recipient_phone text,_payment_method text,
 _payment_provider text,_destination_account_number text,_external_reference text,_paid_on date,_funding_account_id uuid
) RETURNS public.agent_redemption_receipts LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE v_actor uuid:=auth.uid(); v_redemption public.agent_redemptions%ROWTYPE;
 v_expense_account uuid; v_disbursement public.finance_disbursements%ROWTYPE;
 v_receipt public.agent_redemption_receipts%ROWTYPE; v_client_refs text; v_method text; v_receipt_ref text;
BEGIN
 IF v_actor IS NULL OR NOT public.has_permission(v_actor,'agents.manage')
 OR NOT public.has_permission(v_actor,'finance.payments.manage') OR NOT public.has_permission(v_actor,'finance.create') THEN
  RAISE EXCEPTION 'Agent management and finance payment permissions are required to record this payment.'; END IF;
 SELECT * INTO v_redemption FROM public.agent_redemptions WHERE id=_redemption_id FOR UPDATE;
 IF NOT FOUND OR v_redemption.status<>'approved' THEN RAISE EXCEPTION 'Only an approved redemption can be paid. Approve it first.'; END IF;
 IF EXISTS(SELECT 1 FROM public.agent_redemption_receipts WHERE redemption_id=_redemption_id) THEN RAISE EXCEPTION 'A receipt has already been issued for this redemption.'; END IF;
 IF length(trim(coalesce(_transaction_id,'')))<3 OR length(trim(coalesce(_recipient_name,'')))<2
 OR length(trim(coalesce(_recipient_phone,'')))<7 OR length(trim(coalesce(_destination_account_number,'')))<4 OR _paid_on IS NULL THEN
  RAISE EXCEPTION 'Enter the transaction ID, recipient name, phone/account number and payment date.'; END IF;
 IF _payment_method NOT IN ('bank','mobile_money') THEN RAISE EXCEPTION 'Unsupported payout method.'; END IF;
 SELECT string_agg(c.client_ref,', ' ORDER BY c.client_ref) INTO v_client_refs
 FROM public.agent_redemption_client_allocations x JOIN public.clients c ON c.id=x.client_id WHERE x.redemption_id=_redemption_id;
 IF v_client_refs IS NULL THEN RAISE EXCEPTION 'This redemption has no linked referral clients. Review the token allocation before payment.'; END IF;
 SELECT id INTO v_expense_account FROM public.finance_accounts WHERE account_code='5000' AND is_active AND account_type='expense';
 IF v_expense_account IS NULL THEN RAISE EXCEPTION 'The operating expenses account is missing. Configure Finance first.'; END IF;
 v_method:=CASE WHEN _payment_method='bank' THEN 'bank_transfer' ELSE 'mobile_money' END;
 v_disbursement:=public.create_finance_disbursement('other',_recipient_name,
 'Agent token redemption '||v_redemption.id::text||' · '||v_redemption.tokens_used||' token(s) · referred clients: '||v_client_refs,
 v_redemption.amount,v_redemption.currency,v_method,_transaction_id,_paid_on,v_expense_account,NULL,_funding_account_id);
 v_receipt_ref:='KAL-AR-'||to_char(now(),'YYMMDD')||'-'||upper(substr(replace(gen_random_uuid()::text,'-',''),1,8));
 INSERT INTO public.agent_redemption_receipts(receipt_ref,redemption_id,disbursement_id,finance_payment_ref,recipient_name,recipient_phone,payment_method,payment_provider,
 destination_account_number,transaction_id,external_reference,amount,currency,paid_on,purpose,issued_by)
 VALUES(v_receipt_ref,_redemption_id,v_disbursement.id,v_disbursement.payment_ref,_recipient_name,_recipient_phone,_payment_method,
 nullif(trim(coalesce(_payment_provider,'')),''),_destination_account_number,_transaction_id,
 nullif(trim(coalesce(_external_reference,'')),''),v_redemption.amount,v_redemption.currency,_paid_on,
 'Agent token redemption for client referrals: '||v_client_refs,v_actor) RETURNING * INTO v_receipt;
 UPDATE public.agent_redemptions SET status='paid',processed_by=v_actor,processed_at=now() WHERE id=_redemption_id;
 INSERT INTO public.audit_logs(actor_id,action,entity_type,entity_id,new_value)
 VALUES(v_actor,'agent.redemption_paid','agent_redemptions',_redemption_id::text,
 jsonb_build_object('receipt_ref',v_receipt_ref,'disbursement_ref',v_disbursement.payment_ref,'transaction_id',_transaction_id,
 'amount',v_redemption.amount,'currency',v_redemption.currency,'client_refs',v_client_refs,'journal_entry_id',v_disbursement.journal_entry_id));
 RETURN v_receipt;
END; $$;
REVOKE EXECUTE ON FUNCTION public.record_agent_redemption_payment(uuid,text,text,text,text,text,text,text,date,uuid) FROM anon, PUBLIC;
GRANT EXECUTE ON FUNCTION public.record_agent_redemption_payment(uuid,text,text,text,text,text,text,text,date,uuid) TO authenticated;
COMMIT;
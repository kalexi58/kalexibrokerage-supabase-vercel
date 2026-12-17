-- Client registration photo requirement, token-to-client redemption allocation,
-- payout destination confirmation, immutable receipts and finance disbursement linkage.
BEGIN;

CREATE OR REPLACE FUNCTION public.can_upload_client_registration_attachment(p_path text)
RETURNS boolean LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = public, storage, pg_temp AS $$
DECLARE v_parts text[];
BEGIN
  IF p_path IS NULL OR p_path LIKE '%..%' OR p_path LIKE '/%' THEN RETURN false; END IF;
  v_parts := string_to_array(p_path, '/');
  IF coalesce(array_length(v_parts, 1), 0) <> 3 THEN RETURN false; END IF;
  IF v_parts[1] = 'pending' THEN
    RETURN EXISTS (SELECT 1 FROM public.client_registration_invites i
      WHERE i.token=v_parts[2] AND i.used_at IS NULL AND i.expires_at>now());
  END IF;
  RETURN EXISTS (
    SELECT 1 FROM public.client_registration_invites i
    JOIN public.clients c ON c.registered_by=i.created_by AND c.client_ref=v_parts[1]
    WHERE i.token=v_parts[2] AND i.used_at IS NOT NULL
      AND i.used_at>now()-interval '2 hours'
      AND c.created_at BETWEEN i.used_at-interval '1 minute' AND i.used_at+interval '1 minute'
  );
END; $$;
REVOKE ALL ON FUNCTION public.can_upload_client_registration_attachment(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.can_upload_client_registration_attachment(text) TO anon, authenticated;

DROP FUNCTION IF EXISTS public.submit_client_registration(text,text,text,text,text,text,text,text);
CREATE OR REPLACE FUNCTION public.submit_client_registration(
 p_token text,p_full_name text,p_phone text,p_email text,p_company_name text,
 p_client_type text,p_sector text,p_requirement text,p_photo_path text,p_photo_name text,p_photo_type text
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public, storage, pg_temp AS $$
DECLARE v_invite public.client_registration_invites%ROWTYPE; v_client_id uuid; v_client_ref text;
BEGIN
 IF length(trim(coalesce(p_full_name,'')))<2 OR length(trim(coalesce(p_phone,'')))<6
 OR length(trim(coalesce(p_requirement,'')))<5 THEN RAISE EXCEPTION 'Please complete all required fields'; END IF;
 IF length(p_full_name)>120 OR length(p_phone)>30 OR length(coalesce(p_email,''))>255
 OR length(coalesce(p_company_name,''))>160 OR length(p_requirement)>2000 THEN
   RAISE EXCEPTION 'One or more fields exceed the allowed length'; END IF;
 IF coalesce(p_email,'')<>'' AND p_email !~* '^[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}$' THEN
   RAISE EXCEPTION 'Enter a valid email address'; END IF;
 IF p_photo_type NOT IN ('image/jpeg','image/png','image/webp') OR nullif(trim(p_photo_name),'') IS NULL
 OR split_part(p_photo_path,'/',1)<>'pending' OR split_part(p_photo_path,'/',2)<>p_token
 OR NOT public.can_upload_client_registration_attachment(p_photo_path)
 OR NOT EXISTS(SELECT 1 FROM storage.objects WHERE bucket_id='client-registration-attachments' AND name=p_photo_path) THEN
   RAISE EXCEPTION 'A valid profile photograph is required before registration can be submitted.'; END IF;
 SELECT * INTO v_invite FROM public.client_registration_invites WHERE token=p_token FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Invalid registration invitation'; END IF;
 IF v_invite.used_at IS NOT NULL THEN RAISE EXCEPTION 'This invitation has already been used'; END IF;
 IF v_invite.expires_at<now() THEN RAISE EXCEPTION 'This invitation has expired'; END IF;
 IF EXISTS(SELECT 1 FROM public.clients WHERE regexp_replace(phone,'[^0-9]','','g')=regexp_replace(trim(p_phone),'[^0-9]','','g')) THEN
   RAISE EXCEPTION 'A client with this phone number already exists. Contact Kalexi for assistance.'; END IF;
 IF nullif(trim(coalesce(p_email,'')),'') IS NOT NULL AND EXISTS(SELECT 1 FROM public.clients WHERE lower(email)=lower(trim(p_email))) THEN
   RAISE EXCEPTION 'A client with this email already exists. Contact Kalexi for assistance.'; END IF;
 INSERT INTO public.clients(full_name,phone,email,company_name,client_type,sector,requirement,status,registered_by,photo_path)
 VALUES(trim(p_full_name),trim(p_phone),nullif(trim(coalesce(p_email,'')),''),nullif(trim(coalesce(p_company_name,'')),''),
 trim(p_client_type),trim(p_sector),trim(p_requirement),'pending_verification',v_invite.created_by,p_photo_path)
 RETURNING id,client_ref INTO v_client_id,v_client_ref;
 INSERT INTO public.client_registration_attachments(client_ref,file_name,file_path,file_type,file_category)
 VALUES(v_client_ref,left(trim(p_photo_name),255),p_photo_path,p_photo_type,'profile_photo');
 UPDATE public.client_registration_invites SET used_at=now() WHERE id=v_invite.id;
 RETURN jsonb_build_object('success',true,'client_id',v_client_id,'client_ref',v_client_ref);
END; $$;
REVOKE ALL ON FUNCTION public.submit_client_registration(text,text,text,text,text,text,text,text,text,text,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.submit_client_registration(text,text,text,text,text,text,text,text,text,text,text) TO anon, authenticated;

ALTER TABLE public.agent_redemptions
 ADD COLUMN IF NOT EXISTS payment_method text,
 ADD COLUMN IF NOT EXISTS payment_provider text,
 ADD COLUMN IF NOT EXISTS payment_account_name text,
 ADD COLUMN IF NOT EXISTS payment_account_number text;

CREATE TABLE IF NOT EXISTS public.agent_redemption_client_allocations (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 redemption_id uuid NOT NULL REFERENCES public.agent_redemptions(id) ON DELETE CASCADE,
 agent_id uuid NOT NULL REFERENCES public.agents(id) ON DELETE CASCADE,
 token_ledger_id uuid NOT NULL UNIQUE REFERENCES public.agent_token_ledger(id) ON DELETE RESTRICT,
 client_id uuid NOT NULL REFERENCES public.clients(id) ON DELETE RESTRICT,
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_agent_redemption_allocations_redemption ON public.agent_redemption_client_allocations(redemption_id);
ALTER TABLE public.agent_redemption_client_allocations ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.agent_redemption_client_allocations FROM anon, authenticated;
GRANT SELECT ON public.agent_redemption_client_allocations TO authenticated;
DROP POLICY IF EXISTS agent_redemption_allocations_staff_read ON public.agent_redemption_client_allocations;
CREATE POLICY agent_redemption_allocations_staff_read ON public.agent_redemption_client_allocations
 FOR SELECT TO authenticated USING(public.has_permission(auth.uid(),'agents.view') OR EXISTS(
  SELECT 1 FROM public.agents a WHERE a.id=agent_id AND a.user_id=auth.uid()
 ));

CREATE TABLE IF NOT EXISTS public.agent_redemption_receipts (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 receipt_ref text NOT NULL UNIQUE,
 redemption_id uuid NOT NULL UNIQUE REFERENCES public.agent_redemptions(id) ON DELETE RESTRICT,
 disbursement_id uuid NOT NULL UNIQUE REFERENCES public.finance_disbursements(id) ON DELETE RESTRICT,
 recipient_name text NOT NULL, recipient_phone text NOT NULL, payment_method text NOT NULL,
 payment_provider text, destination_account_number text NOT NULL, transaction_id text NOT NULL,
 external_reference text, amount numeric(14,2) NOT NULL CHECK(amount>0), currency text NOT NULL DEFAULT 'UGX',
 paid_on date NOT NULL, purpose text NOT NULL, issued_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
 created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.agent_redemption_receipts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.agent_redemption_receipts FROM anon, authenticated;
GRANT SELECT ON public.agent_redemption_receipts TO authenticated;
DROP POLICY IF EXISTS agent_redemption_receipts_authorized_read ON public.agent_redemption_receipts;
CREATE POLICY agent_redemption_receipts_authorized_read ON public.agent_redemption_receipts
 FOR SELECT TO authenticated USING(public.has_permission(auth.uid(),'agents.view') OR EXISTS(
  SELECT 1 FROM public.agent_redemptions r JOIN public.agents a ON a.id=r.agent_id
  WHERE r.id=redemption_id AND a.user_id=auth.uid()
 ));

REVOKE ALL ON FUNCTION public.request_agent_token_redemption(integer) FROM PUBLIC, authenticated;
CREATE OR REPLACE FUNCTION public.request_agent_token_redemption(
 _tokens integer,_payment_method text,_payment_provider text,_payment_account_name text,_payment_account_number text
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE v_actor uuid:=auth.uid(); v_agent public.agents%ROWTYPE; v_earned bigint; v_reserved bigint;
 v_available bigint; v_amount numeric(14,2); v_redemption_id uuid; v_allocated integer;
BEGIN
 IF v_actor IS NULL THEN RAISE EXCEPTION 'Authentication required.'; END IF;
 IF NOT public.maintenance_access_allowed() THEN RAISE EXCEPTION 'Agent reward processing is unavailable during maintenance.'; END IF;
 IF _tokens IS NULL OR _tokens<1 THEN RAISE EXCEPTION 'Enter a valid number of tokens.'; END IF;
 IF _payment_method NOT IN ('mobile_money','bank') OR length(trim(coalesce(_payment_account_name,'')))<2
 OR length(trim(coalesce(_payment_account_number,'')))<4 THEN
  RAISE EXCEPTION 'Confirm your payment method, account name and destination number before requesting redemption.'; END IF;
 SELECT * INTO v_agent FROM public.agents WHERE user_id=v_actor AND status='active' AND expires_at>now() FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Only active, verified agents can redeem tokens.'; END IF;
 SELECT coalesce(sum(token_delta),0)::bigint INTO v_earned FROM public.agent_token_ledger WHERE agent_id=v_agent.id;
 SELECT coalesce(sum(tokens_used),0)::bigint INTO v_reserved FROM public.agent_redemptions WHERE agent_id=v_agent.id AND status<>'rejected';
 v_available:=v_earned-v_reserved;
 IF v_available<0 THEN RAISE EXCEPTION 'Your token balance needs company review. Contact Kalexi.'; END IF;
 IF _tokens>v_available THEN RAISE EXCEPTION 'Insufficient tokens. Available: %, requested: %.',v_available,_tokens; END IF;
 v_amount:=_tokens*1000;
 INSERT INTO public.agent_redemptions(agent_id,tokens_used,amount,currency,status,payment_method,payment_provider,payment_account_name,payment_account_number)
 VALUES(v_agent.id,_tokens,v_amount,'UGX','requested',_payment_method,nullif(trim(coalesce(_payment_provider,'')),''),trim(_payment_account_name),trim(_payment_account_number))
 RETURNING id INTO v_redemption_id;
 WITH candidates AS (
  SELECT l.id,l.reference_id AS client_id FROM public.agent_token_ledger l
  WHERE l.agent_id=v_agent.id AND l.entry_type='earned' AND l.reference_type='client' AND l.reference_id IS NOT NULL
  AND NOT EXISTS(SELECT 1 FROM public.agent_redemption_client_allocations x WHERE x.token_ledger_id=l.id)
  ORDER BY l.created_at,l.id LIMIT _tokens FOR UPDATE
 )
 INSERT INTO public.agent_redemption_client_allocations(redemption_id,agent_id,token_ledger_id,client_id)
 SELECT v_redemption_id,v_agent.id,id,client_id FROM candidates;
 GET DIAGNOSTICS v_allocated=ROW_COUNT;
 IF v_allocated<>_tokens THEN RAISE EXCEPTION 'Your token referral records need review. The request was not saved.'; END IF;
 INSERT INTO public.audit_logs(actor_id,action,entity_type,entity_id,new_value)
 VALUES(v_actor,'agent.tokens_redemption_requested','agent_redemptions',v_redemption_id::text,
 jsonb_build_object('agent_id',v_agent.id,'tokens',_tokens,'amount',v_amount,'currency','UGX','status','requested',
 'payment_method',_payment_method,'payment_provider',_payment_provider,'payment_account_name',_payment_account_name,'payment_account_number',_payment_account_number));
 RETURN jsonb_build_object('success',true,'redemption_id',v_redemption_id,'tokens',_tokens,'amount',v_amount,'currency','UGX','status','requested','remaining_tokens',v_available-_tokens);
END; $$;
REVOKE ALL ON FUNCTION public.request_agent_token_redemption(integer,text,text,text,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.request_agent_token_redemption(integer,text,text,text,text) TO authenticated;

CREATE OR REPLACE FUNCTION public.set_agent_redemption_status(_redemption_id uuid,_next_status text)
RETURNS public.agent_redemptions LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE v_actor uuid:=auth.uid(); v_redemption public.agent_redemptions%ROWTYPE; v_updated public.agent_redemptions%ROWTYPE;
BEGIN
 IF v_actor IS NULL OR NOT public.has_permission(v_actor,'agents.manage') THEN RAISE EXCEPTION 'You do not have permission to process agent rewards.'; END IF;
 IF _next_status NOT IN ('approved','rejected') THEN RAISE EXCEPTION 'Payments must be recorded with the payment form. Only approval or rejection is available here.'; END IF;
 SELECT * INTO v_redemption FROM public.agent_redemptions WHERE id=_redemption_id FOR UPDATE;
 IF NOT FOUND OR v_redemption.status NOT IN ('requested','pending') THEN RAISE EXCEPTION 'This request is no longer available. Refresh and try again.'; END IF;
 UPDATE public.agent_redemptions SET status=_next_status,processed_by=v_actor,processed_at=now() WHERE id=_redemption_id RETURNING * INTO v_updated;
 IF _next_status='rejected' THEN DELETE FROM public.agent_redemption_client_allocations WHERE redemption_id=_redemption_id; END IF;
 INSERT INTO public.audit_logs(actor_id,action,entity_type,entity_id,previous_value,new_value)
 VALUES(v_actor,'agent.redemption_'||_next_status,'agent_redemptions',_redemption_id::text,
 jsonb_build_object('status',v_redemption.status),jsonb_build_object('status',_next_status));
 RETURN v_updated;
END; $$;
REVOKE ALL ON FUNCTION public.set_agent_redemption_status(uuid,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.set_agent_redemption_status(uuid,text) TO authenticated;

CREATE OR REPLACE FUNCTION public.record_agent_redemption_payment(
 _redemption_id uuid,_transaction_id text,_recipient_name text,_recipient_phone text,_payment_method text,
 _payment_provider text,_destination_account_number text,_external_reference text,_paid_on date,_funding_account_id uuid
) RETURNS public.agent_redemption_receipts LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE v_actor uuid:=auth.uid(); v_redemption public.agent_redemptions%ROWTYPE; v_agent public.agents%ROWTYPE;
 v_expense_account uuid; v_disbursement public.finance_disbursements%ROWTYPE;
 v_receipt public.agent_redemption_receipts%ROWTYPE; v_client_refs text; v_method text; v_receipt_ref text;
BEGIN
 IF v_actor IS NULL OR NOT public.has_permission(v_actor,'agents.manage')
 OR NOT public.has_permission(v_actor,'finance.payments.manage') OR NOT public.has_permission(v_actor,'finance.create') THEN
  RAISE EXCEPTION 'Agent management and finance payment permissions are required to record this payment.'; END IF;
 SELECT * INTO v_redemption FROM public.agent_redemptions WHERE id=_redemption_id FOR UPDATE;
 IF NOT FOUND OR v_redemption.status<>'approved' THEN RAISE EXCEPTION 'Only an approved redemption can be paid. Approve it first.'; END IF;
 IF EXISTS(SELECT 1 FROM public.agent_redemption_receipts WHERE redemption_id=_redemption_id) THEN RAISE EXCEPTION 'A receipt has already been issued for this redemption.'; END IF;
 SELECT * INTO v_agent FROM public.agents WHERE id=v_redemption.agent_id;
 IF NOT FOUND THEN RAISE EXCEPTION 'Agent record not found.'; END IF;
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
 INSERT INTO public.agent_redemption_receipts(receipt_ref,redemption_id,disbursement_id,recipient_name,recipient_phone,payment_method,payment_provider,
 destination_account_number,transaction_id,external_reference,amount,currency,paid_on,purpose,issued_by)
 VALUES(v_receipt_ref,_redemption_id,v_disbursement.id,_recipient_name,_recipient_phone,_payment_method,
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
REVOKE ALL ON FUNCTION public.record_agent_redemption_payment(uuid,text,text,text,text,text,text,text,date,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.record_agent_redemption_payment(uuid,text,text,text,text,text,text,text,date,uuid) TO authenticated;

NOTIFY pgrst, 'reload schema';
COMMIT;
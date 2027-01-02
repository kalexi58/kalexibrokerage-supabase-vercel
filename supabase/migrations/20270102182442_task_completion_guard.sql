CREATE OR REPLACE FUNCTION public.prevent_task_completion_unless_clear()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp
AS $$
DECLARE has_open_verification boolean:=false; has_open_risk boolean:=false; has_open_invoice boolean:=false;
BEGIN
 IF lower(coalesce(NEW.status,'')) NOT IN ('completed','complete','done') OR lower(coalesce(OLD.status,'')) IN ('completed','complete','done') THEN RETURN NEW; END IF;
 IF NEW.requires_verification AND NOT NEW.verification_complete THEN RAISE EXCEPTION 'Task cannot be completed: required verification is still outstanding'; END IF;
 IF NEW.requires_verification AND (NEW.client_id IS NOT NULL OR NEW.deal_id IS NOT NULL) THEN
  SELECT EXISTS(SELECT 1 FROM public.verifications v WHERE v.archived_at IS NULL AND ((NEW.deal_id IS NOT NULL AND v.deal_id=NEW.deal_id) OR (NEW.client_id IS NOT NULL AND v.client_id=NEW.client_id)) AND lower(coalesce(v.status,'')) NOT IN ('verified','approved','cleared','passed','complete','completed')) INTO has_open_verification;
  IF has_open_verification THEN RAISE EXCEPTION 'Task cannot be completed: a linked verification is unresolved'; END IF;
 END IF;
 IF NEW.risk_clearance_required AND NOT NEW.risk_clearance_complete THEN RAISE EXCEPTION 'Task cannot be completed: risk clearance is still outstanding'; END IF;
 IF NEW.risk_clearance_required AND (NEW.client_id IS NOT NULL OR NEW.deal_id IS NOT NULL) THEN
  SELECT EXISTS(SELECT 1 FROM public.risk_cases r WHERE r.archived_at IS NULL AND ((NEW.deal_id IS NOT NULL AND r.deal_id=NEW.deal_id) OR (NEW.client_id IS NOT NULL AND r.client_id=NEW.client_id)) AND lower(coalesce(r.status,'')) NOT IN ('resolved','cleared','closed','approved','complete','completed')) INTO has_open_risk;
  IF has_open_risk THEN RAISE EXCEPTION 'Task cannot be completed: a linked risk case is unresolved'; END IF;
 END IF;
 IF NEW.invoice_required AND NOT NEW.invoice_complete THEN RAISE EXCEPTION 'Task cannot be completed: the required invoice is not settled'; END IF;
 IF NEW.invoice_required AND (NEW.client_id IS NOT NULL OR NEW.deal_id IS NOT NULL) THEN
  SELECT EXISTS(SELECT 1 FROM public.invoices i WHERE i.archived_at IS NULL AND ((NEW.deal_id IS NOT NULL AND i.deal_id=NEW.deal_id) OR (NEW.client_id IS NOT NULL AND i.client_id=NEW.client_id)) AND lower(coalesce(i.status,'')) NOT IN ('paid','settled','void','cancelled','waived','closed')) INTO has_open_invoice;
  IF has_open_invoice THEN RAISE EXCEPTION 'Task cannot be completed: a linked invoice remains outstanding'; END IF;
 END IF;
 IF coalesce(NEW.charge_amount,0)>0 AND lower(coalesce(NEW.payment_status,'')) NOT IN ('paid','waived') THEN RAISE EXCEPTION 'Task cannot be completed: the task charge has not been paid'; END IF;
 NEW.completed_at:=coalesce(NEW.completed_at,now()); RETURN NEW;
END; $$;
DROP TRIGGER IF EXISTS prevent_task_completion_before_update ON public.tasks;
CREATE TRIGGER prevent_task_completion_before_update BEFORE UPDATE OF status ON public.tasks FOR EACH ROW EXECUTE FUNCTION public.prevent_task_completion_unless_clear();
REVOKE ALL ON FUNCTION public.prevent_task_completion_unless_clear() FROM PUBLIC,anon,authenticated;
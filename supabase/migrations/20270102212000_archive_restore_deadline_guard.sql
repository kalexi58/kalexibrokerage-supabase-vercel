
-- Enforce the 30-day recovery deadline even for older clients that update source
-- rows directly instead of calling restore_archived_record.
CREATE OR REPLACE FUNCTION public.prevent_late_archive_restore()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp
AS $$
DECLARE archived_on timestamptz;
BEGIN
 IF OLD.archived_at IS NOT NULL AND NEW.archived_at IS NULL THEN
  SELECT max(ar.archived_at) INTO archived_on FROM public.archive_records ar
   WHERE ar.entity_type=TG_TABLE_NAME AND ar.entity_id=OLD.id AND ar.state='archived';
  IF archived_on IS NULL THEN RAISE EXCEPTION 'Restore blocked: no matching archive record exists'; END IF;
  IF archived_on<=now()-interval '30 days' THEN RAISE EXCEPTION 'Restore blocked: the mandatory 30-day recovery period has expired'; END IF;
 END IF;
 RETURN NEW;
END; $$;

DO $$ DECLARE t text; BEGIN
 FOREACH t IN ARRAY ARRAY['brand_templates','client_requirements','clients','commissions','communications','companies','company_investments','contacts','deal_parties','deals','document_versions','documents','form_submissions','forms','invoices','media','negotiations','objective_progress','objectives','offers','opportunities','opportunity_matches','projects','properties','property_files','receipts','research_cases','risk_cases','strategic_ideas','tasks','transactions','verification_items','verifications','founder_contributions','agents']
 LOOP
  IF EXISTS(SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name=t AND column_name='archived_at') THEN
   EXECUTE format('DROP TRIGGER IF EXISTS prevent_late_archive_restore_before_update ON public.%I',t);
   EXECUTE format('CREATE TRIGGER prevent_late_archive_restore_before_update BEFORE UPDATE OF archived_at ON public.%I FOR EACH ROW EXECUTE FUNCTION public.prevent_late_archive_restore()',t);
  END IF;
 END LOOP;
END $$;

CREATE OR REPLACE FUNCTION public.guard_archive_record_restore()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp
AS $$
DECLARE source_is_restored boolean;
BEGIN
 IF OLD.state='archived' AND NEW.state='restored' THEN
  IF OLD.archived_at<=now()-interval '30 days' THEN RAISE EXCEPTION 'Restore blocked: the mandatory 30-day recovery period has expired'; END IF;
  IF OLD.entity_type !~ '^[a-z_][a-z0-9_]*$' OR NOT EXISTS(SELECT 1 FROM information_schema.tables WHERE table_schema='public' AND table_name=OLD.entity_type) THEN RAISE EXCEPTION 'Invalid archive record type'; END IF;
  EXECUTE format('SELECT (archived_at IS NULL) FROM public.%I WHERE id=$1',OLD.entity_type) INTO source_is_restored USING OLD.entity_id;
  IF source_is_restored IS DISTINCT FROM TRUE THEN RAISE EXCEPTION 'Restore blocked: restore the source record through the authorised restore process'; END IF;
 END IF;
 RETURN NEW;
END; $$;

CREATE OR REPLACE FUNCTION public.audit_direct_archive_restore()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,auth,pg_temp
AS $$
DECLARE actor_email text;
BEGIN
 IF OLD.state='archived' AND NEW.state='restored' AND current_setting('kalexi.restore_audited',true) IS DISTINCT FROM 'on' THEN
  IF auth.uid() IS NOT NULL THEN SELECT email INTO actor_email FROM public.profiles WHERE id=auth.uid(); END IF;
  INSERT INTO public.audit_logs(actor_id,actor_email,action,entity_type,entity_id,previous_value,new_value,metadata)
  VALUES(auth.uid(),actor_email,'archive.restored',OLD.entity_type,OLD.entity_id::text,jsonb_build_object('state','archived'),jsonb_build_object('state','restored','reason',NEW.restore_reason),jsonb_build_object('archive_id',OLD.id,'source','archive_records_trigger'));
 END IF;
 RETURN NEW;
END; $$;

DROP TRIGGER IF EXISTS guard_archive_record_restore_before_update ON public.archive_records;
CREATE TRIGGER guard_archive_record_restore_before_update BEFORE UPDATE OF state ON public.archive_records FOR EACH ROW EXECUTE FUNCTION public.guard_archive_record_restore();
DROP TRIGGER IF EXISTS audit_direct_archive_restore_after_update ON public.archive_records;
CREATE TRIGGER audit_direct_archive_restore_after_update AFTER UPDATE OF state ON public.archive_records FOR EACH ROW EXECUTE FUNCTION public.audit_direct_archive_restore();

CREATE OR REPLACE FUNCTION public.restore_archived_record(_archive_id uuid,_reason text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,auth,pg_temp
AS $$
DECLARE a public.archive_records%ROWTYPE; has_status boolean;
BEGIN
 IF auth.uid() IS NULL OR NOT has_permission(auth.uid(),'archive.restore') THEN RAISE EXCEPTION 'You are not authorised to restore archived records'; END IF;
 IF nullif(btrim(_reason),'') IS NULL THEN RAISE EXCEPTION 'A restoration reason is required'; END IF;
 SELECT * INTO a FROM public.archive_records WHERE id=_archive_id AND state='archived' FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Archived record not found'; END IF;
 IF a.archived_at<=now()-interval '30 days' THEN RAISE EXCEPTION 'The 30-day restoration period has expired'; END IF;
 IF a.entity_type !~ '^[a-z_][a-z0-9_]*$' OR NOT EXISTS(SELECT 1 FROM information_schema.tables WHERE table_schema='public' AND table_name=a.entity_type) THEN RAISE EXCEPTION 'Invalid archive record type'; END IF;
 SELECT EXISTS(SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name=a.entity_type AND column_name='status') INTO has_status;
 IF has_status THEN EXECUTE format('UPDATE public.%I SET archived_at=NULL,archived_by=NULL,archive_reason=NULL,status=$2 WHERE id=$1',a.entity_type) USING a.entity_id,coalesce(a.previous_status,'active');
 ELSE EXECUTE format('UPDATE public.%I SET archived_at=NULL,archived_by=NULL,archive_reason=NULL WHERE id=$1',a.entity_type) USING a.entity_id; END IF;
 PERFORM set_config('kalexi.restore_audited','on',true);
 UPDATE public.archive_records SET state='restored',restored_by=auth.uid(),restored_at=now(),restore_reason=btrim(_reason),updated_at=now() WHERE id=_archive_id;
 INSERT INTO public.audit_logs(actor_id,action,entity_type,entity_id,previous_value,new_value,metadata)
 VALUES(auth.uid(),'archive.restored',a.entity_type,a.entity_id::text,jsonb_build_object('state','archived'),jsonb_build_object('state','restored','reason',btrim(_reason)),jsonb_build_object('archive_id',_archive_id));
 RETURN jsonb_build_object('success',true,'entity_type',a.entity_type,'entity_id',a.entity_id);
END; $$;

REVOKE ALL ON FUNCTION public.prevent_late_archive_restore() FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.guard_archive_record_restore() FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.audit_direct_archive_restore() FROM PUBLIC,anon,authenticated;

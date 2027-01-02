-- Kalexi: global archive enforcement, employee IDs, founder contributions and follow-up operations.
CREATE SEQUENCE IF NOT EXISTS public.employee_ref_seq START WITH 1;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS employee_ref text;
UPDATE public.profiles SET employee_ref='KBL-EMP-'||lpad(nextval('public.employee_ref_seq')::text,6,'0') WHERE employee_ref IS NULL;
ALTER TABLE public.profiles ALTER COLUMN employee_ref SET DEFAULT ('KBL-EMP-'||lpad(nextval('public.employee_ref_seq')::text,6,'0'));
ALTER TABLE public.profiles ALTER COLUMN employee_ref SET NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS profiles_employee_ref_uidx ON public.profiles(employee_ref);

ALTER TABLE public.tasks
 ADD COLUMN IF NOT EXISTS stage text NOT NULL DEFAULT 'open',
 ADD COLUMN IF NOT EXISTS next_action text,
 ADD COLUMN IF NOT EXISTS next_follow_up_at timestamptz,
 ADD COLUMN IF NOT EXISTS last_follow_up_at timestamptz,
 ADD COLUMN IF NOT EXISTS follow_up_notes text,
 ADD COLUMN IF NOT EXISTS charge_amount numeric(18,2),
 ADD COLUMN IF NOT EXISTS charge_currency text NOT NULL DEFAULT 'UGX',
 ADD COLUMN IF NOT EXISTS payment_status text NOT NULL DEFAULT 'not_required',
 ADD COLUMN IF NOT EXISTS evidence_url text,
 ADD COLUMN IF NOT EXISTS requires_verification boolean NOT NULL DEFAULT false,
 ADD COLUMN IF NOT EXISTS verification_complete boolean NOT NULL DEFAULT false,
 ADD COLUMN IF NOT EXISTS risk_clearance_required boolean NOT NULL DEFAULT false,
 ADD COLUMN IF NOT EXISTS risk_clearance_complete boolean NOT NULL DEFAULT false,
 ADD COLUMN IF NOT EXISTS invoice_required boolean NOT NULL DEFAULT false,
 ADD COLUMN IF NOT EXISTS invoice_complete boolean NOT NULL DEFAULT false,
 ADD COLUMN IF NOT EXISTS completed_at timestamptz;
CREATE INDEX IF NOT EXISTS tasks_follow_up_due_idx ON public.tasks(next_follow_up_at) WHERE archived_at IS NULL AND status <> 'completed';

CREATE SEQUENCE IF NOT EXISTS public.founder_contribution_ref_seq START WITH 1;
CREATE TABLE IF NOT EXISTS public.founder_contributions (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 contribution_ref text NOT NULL UNIQUE DEFAULT ('KBL-FCN-'||lpad(nextval('public.founder_contribution_ref_seq')::text,6,'0')),
 contributor_name text NOT NULL, contribution_type text NOT NULL CHECK (contribution_type IN ('cash','asset','service','time','expense','other')),
 description text NOT NULL, amount numeric(18,2), currency text NOT NULL DEFAULT 'UGX',
 contribution_date date NOT NULL DEFAULT current_date, evidence_url text,
 verification_status text NOT NULL DEFAULT 'pending' CHECK (verification_status IN ('pending','verified','rejected')),
 verified_by uuid REFERENCES auth.users(id), verified_at timestamptz, verification_note text,
 created_by uuid REFERENCES auth.users(id), created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
 archived_at timestamptz, archived_by uuid REFERENCES auth.users(id), archive_reason text
);
ALTER TABLE public.founder_contributions ENABLE ROW LEVEL SECURITY;
GRANT SELECT,INSERT,UPDATE ON public.founder_contributions TO authenticated;
CREATE POLICY founder_contributions_view ON public.founder_contributions FOR SELECT TO authenticated USING (has_permission(auth.uid(),'founder.view'));
CREATE POLICY founder_contributions_create ON public.founder_contributions FOR INSERT TO authenticated WITH CHECK (has_permission(auth.uid(),'founder.create') AND created_by=auth.uid());
CREATE POLICY founder_contributions_update ON public.founder_contributions FOR UPDATE TO authenticated USING (has_permission(auth.uid(),'founder.edit') OR has_permission(auth.uid(),'founder.approve')) WITH CHECK (has_permission(auth.uid(),'founder.edit') OR has_permission(auth.uid(),'founder.approve'));
CREATE INDEX IF NOT EXISTS founder_contributions_date_idx ON public.founder_contributions(contribution_date DESC) WHERE archived_at IS NULL;

CREATE OR REPLACE FUNCTION public.capture_archive_snapshot() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,auth,pg_temp AS $$
DECLARE o jsonb:=to_jsonb(OLD); n jsonb:=to_jsonb(NEW); objs jsonb:='[]'::jsonb; extra jsonb:='[]'::jsonb; rid uuid; actor uuid; ref text; title_value text;
BEGIN
 IF OLD.archived_at IS NOT NULL OR NEW.archived_at IS NULL THEN RETURN NEW; END IF;
 rid:=(o->>'id')::uuid; actor:=coalesce(auth.uid(),nullif(n->>'archived_by','')::uuid);
 ref:=coalesce(o->>'client_ref',o->>'deal_ref',o->>'objective_ref',o->>'invoice_ref',o->>'receipt_ref',o->>'property_ref',o->>'task_ref',o->>'contribution_ref',o->>'reference');
 title_value:=coalesce(o->>'title',o->>'name',o->>'full_name',o->>'description',o->>'display_name');
 IF TG_TABLE_NAME='clients' AND nullif(o->>'photo_path','') IS NOT NULL THEN objs:=jsonb_build_array(jsonb_build_object('bucket','client-photos','path',o->>'photo_path'));
 ELSIF TG_TABLE_NAME IN ('documents','document_versions') AND nullif(o->>'storage_path','') IS NOT NULL THEN objs:=jsonb_build_array(jsonb_build_object('bucket','kalexi-vault','path',o->>'storage_path'));
 ELSIF TG_TABLE_NAME='media' AND nullif(o->>'storage_path','') IS NOT NULL THEN objs:=jsonb_build_array(jsonb_build_object('bucket','kalexi-vault','path',o->>'storage_path'));
 ELSIF TG_TABLE_NAME='brand_templates' AND nullif(o->>'signature_path','') IS NOT NULL THEN objs:=jsonb_build_array(jsonb_build_object('bucket','kalexi-vault','path',o->>'signature_path'));
 ELSIF TG_TABLE_NAME='property_files' THEN
  IF nullif(o->>'storage_path','') IS NOT NULL THEN objs:=objs||jsonb_build_array(jsonb_build_object('bucket','property-files','path',o->>'storage_path')); END IF;
  IF nullif(o->>'website_public_path','') IS NOT NULL THEN objs:=objs||jsonb_build_array(jsonb_build_object('bucket','kalexi-property-public','path',o->>'website_public_path')); END IF;
 END IF;
 IF TG_TABLE_NAME='documents' THEN SELECT coalesce(jsonb_agg(jsonb_build_object('bucket','kalexi-vault','path',storage_path)),'[]'::jsonb) INTO extra FROM public.document_versions WHERE document_id=rid AND nullif(storage_path,'') IS NOT NULL; objs:=objs||extra; END IF;
 INSERT INTO public.archive_records(entity_type,entity_id,entity_ref,title,original_created_at,original_created_by,previous_status,reason,archived_by,created_by,archived_at,state,snapshot)
 VALUES(TG_TABLE_NAME,rid,ref,title_value,nullif(o->>'created_at','')::timestamptz,nullif(o->>'created_by','')::uuid,o->>'status',coalesce(nullif(n->>'archive_reason',''),'Deleted or archived by an authorised user'),actor,actor,NEW.archived_at,'archived',jsonb_build_object('record',o,'storage_objects',objs));
 RETURN NEW;
END; $$;

CREATE OR REPLACE FUNCTION public.archive_instead_of_delete() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,auth,pg_temp AS $$
BEGIN
 IF current_setting('kalexi.permanent_delete',true)='on' THEN RETURN OLD; END IF;
 IF OLD.archived_at IS NOT NULL THEN RETURN NULL; END IF;
 EXECUTE format('UPDATE public.%I SET archived_at=now(),archived_by=coalesce(auth.uid(),archived_by),archive_reason=coalesce(nullif(archive_reason, ''''),''Deleted by an authorised user'') WHERE id=$1',TG_TABLE_NAME) USING OLD.id;
 RETURN NULL;
END; $$;

DO $$ DECLARE t text; BEGIN
 FOREACH t IN ARRAY ARRAY['brand_templates','client_requirements','clients','commissions','communications','companies','company_investments','contacts','deal_parties','deals','document_versions','documents','form_submissions','forms','invoices','media','negotiations','objective_progress','objectives','offers','opportunities','opportunity_matches','projects','properties','property_files','receipts','research_cases','risk_cases','strategic_ideas','tasks','transactions','verification_items','verifications','founder_contributions'] LOOP
  IF EXISTS(SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name=t AND column_name='archived_at') THEN
   EXECUTE format('DROP TRIGGER IF EXISTS capture_archive_snapshot_after_update ON public.%I',t);
   EXECUTE format('CREATE TRIGGER capture_archive_snapshot_after_update AFTER UPDATE OF archived_at ON public.%I FOR EACH ROW EXECUTE FUNCTION public.capture_archive_snapshot()',t);
   EXECUTE format('DROP TRIGGER IF EXISTS archive_instead_of_delete_before_delete ON public.%I',t);
   EXECUTE format('CREATE TRIGGER archive_instead_of_delete_before_delete BEFORE DELETE ON public.%I FOR EACH ROW EXECUTE FUNCTION public.archive_instead_of_delete()',t);
  END IF;
 END LOOP;
END; $$;

CREATE OR REPLACE FUNCTION public.restore_archived_record(_archive_id uuid,_reason text) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,auth,pg_temp AS $$
DECLARE a public.archive_records%ROWTYPE; has_status boolean;
BEGIN
 IF auth.uid() IS NULL OR NOT has_permission(auth.uid(),'archive.restore') THEN RAISE EXCEPTION 'Not authorised'; END IF;
 IF nullif(btrim(_reason),'') IS NULL THEN RAISE EXCEPTION 'A restoration reason is required'; END IF;
 SELECT * INTO a FROM public.archive_records WHERE id=_archive_id AND state='archived' FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Archived record not found'; END IF;
 IF a.archived_at<=now()-interval '30 days' THEN RAISE EXCEPTION 'The 30-day restoration period has expired'; END IF;
 IF a.entity_type !~ '^[a-z_][a-z0-9_]*$' OR NOT EXISTS(SELECT 1 FROM information_schema.tables WHERE table_schema='public' AND table_name=a.entity_type) THEN RAISE EXCEPTION 'Invalid archive record type'; END IF;
 SELECT EXISTS(SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name=a.entity_type AND column_name='status') INTO has_status;
 IF has_status THEN EXECUTE format('UPDATE public.%I SET archived_at=NULL,archived_by=NULL,archive_reason=NULL,status=$2 WHERE id=$1',a.entity_type) USING a.entity_id,coalesce(a.previous_status,'active');
 ELSE EXECUTE format('UPDATE public.%I SET archived_at=NULL,archived_by=NULL,archive_reason=NULL WHERE id=$1',a.entity_type) USING a.entity_id; END IF;
 UPDATE public.archive_records SET state='restored',restored_by=auth.uid(),restored_at=now(),restore_reason=btrim(_reason),updated_at=now() WHERE id=_archive_id;
 RETURN jsonb_build_object('success',true,'entity_type',a.entity_type,'entity_id',a.entity_id);
END; $$;
REVOKE ALL ON FUNCTION public.restore_archived_record(uuid,text) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.restore_archived_record(uuid,text) TO authenticated;

CREATE OR REPLACE FUNCTION public.purge_expired_archive_record(_archive_id uuid) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE a public.archive_records%ROWTYPE;
BEGIN
 SELECT * INTO a FROM public.archive_records WHERE id=_archive_id AND state='archived' FOR UPDATE;
 IF NOT FOUND THEN RETURN jsonb_build_object('success',false,'reason','not_found'); END IF;
 IF a.archived_at>now()-interval '30 days' THEN RAISE EXCEPTION '30-day retention period is not complete'; END IF;
 IF a.entity_type !~ '^[a-z_][a-z0-9_]*$' OR NOT EXISTS(SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name=a.entity_type AND column_name='archived_at') THEN RAISE EXCEPTION 'Ineligible archive type'; END IF;
 PERFORM set_config('kalexi.permanent_delete','on',true);
 EXECUTE format('DELETE FROM public.%I WHERE id=$1 AND archived_at IS NOT NULL',a.entity_type) USING a.entity_id;
 DELETE FROM public.archive_records WHERE id=_archive_id;
 RETURN jsonb_build_object('success',true,'entity_type',a.entity_type,'entity_id',a.entity_id);
END; $$;
REVOKE ALL ON FUNCTION public.purge_expired_archive_record(uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.purge_expired_archive_record(uuid) TO service_role;
CREATE OR REPLACE FUNCTION public.permanently_delete_archived_record(_archive_id uuid) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,auth,pg_temp AS $$ BEGIN RAISE EXCEPTION 'Manual permanent deletion is disabled; automatic 30-day retention applies'; END; $$;
REVOKE ALL ON FUNCTION public.permanently_delete_archived_record(uuid) FROM PUBLIC,anon,authenticated;

DO $$ DECLARE j bigint; BEGIN
 SELECT jobid INTO j FROM cron.job WHERE jobname='kalexi-archive-retention-daily' LIMIT 1; IF j IS NOT NULL THEN PERFORM cron.unschedule(j); END IF;
 SELECT jobid INTO j FROM cron.job WHERE jobname='kalexi-archive-retention-five-minute' LIMIT 1; IF j IS NOT NULL THEN PERFORM cron.unschedule(j); END IF;
 PERFORM cron.schedule('kalexi-archive-retention-five-minute','*/5 * * * *',$job$ SELECT net.http_post(url := 'https://dtgtwayfdnwtphwgcymb.supabase.co/functions/v1/kalexi-archive-retention',headers := jsonb_build_object('Content-Type','application/json','x-kalexi-retention-token',(SELECT token FROM public.archive_retention_config WHERE id=true)),body := '{}'::jsonb); $job$);
END; $$;


-- Final compatibility hardening for archiveable tables.
ALTER TABLE public.company_investments ADD COLUMN IF NOT EXISTS archived_by uuid REFERENCES auth.users(id);
ALTER TABLE public.company_investments ADD COLUMN IF NOT EXISTS archive_reason text;
ALTER TABLE public.strategic_ideas ADD COLUMN IF NOT EXISTS archived_by uuid REFERENCES auth.users(id);
ALTER TABLE public.strategic_ideas ADD COLUMN IF NOT EXISTS archive_reason text;
ALTER TABLE public.property_files ADD COLUMN IF NOT EXISTS archive_reason text;
GRANT USAGE, SELECT ON SEQUENCE public.employee_ref_seq TO authenticated;
GRANT USAGE, SELECT ON SEQUENCE public.founder_contribution_ref_seq TO authenticated;

CREATE OR REPLACE FUNCTION public.archive_instead_of_delete()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,auth,pg_temp AS $$
DECLARE set_clause text := 'archived_at=now()'; has_archived_by boolean; has_archive_reason boolean;
BEGIN
 IF current_setting('kalexi.permanent_delete',true)='on' THEN RETURN OLD; END IF;
 IF OLD.archived_at IS NOT NULL THEN RETURN NULL; END IF;
 SELECT EXISTS(SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name=TG_TABLE_NAME AND column_name='archived_by') INTO has_archived_by;
 SELECT EXISTS(SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name=TG_TABLE_NAME AND column_name='archive_reason') INTO has_archive_reason;
 IF has_archived_by THEN set_clause:=set_clause||', archived_by=coalesce(auth.uid(),archived_by)'; END IF;
 IF has_archive_reason THEN set_clause:=set_clause||', archive_reason=coalesce(nullif(archive_reason, ''''),''Deleted by an authorised user'')'; END IF;
 EXECUTE format('UPDATE public.%I SET %s WHERE id=$1',TG_TABLE_NAME,set_clause) USING OLD.id;
 RETURN NULL;
END; $$;

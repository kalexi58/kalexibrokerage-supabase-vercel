
-- Final pass runs after the archive-agent and admin-delete migrations so their
-- trigger/function definitions cannot remove the audit trail or retention guard.
CREATE OR REPLACE FUNCTION public.capture_archive_snapshot()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,auth,pg_temp
AS $$
DECLARE o jsonb:=to_jsonb(OLD); n jsonb:=to_jsonb(NEW); objs jsonb:='[]'::jsonb; extra jsonb:='[]'::jsonb; rid uuid; actor uuid; actor_email text; ref text; title_value text; archive_reason_value text;
BEGIN
 IF OLD.archived_at IS NOT NULL OR NEW.archived_at IS NULL THEN RETURN NEW; END IF;
 rid:=(o->>'id')::uuid; actor:=coalesce(auth.uid(),nullif(n->>'archived_by','')::uuid);
 IF actor IS NOT NULL THEN SELECT email INTO actor_email FROM public.profiles WHERE id=actor; END IF;
 archive_reason_value:=coalesce(nullif(n->>'archive_reason',''),'Deleted or archived by an authorised user');
 ref:=coalesce(o->>'client_ref',o->>'deal_ref',o->>'objective_ref',o->>'invoice_ref',o->>'receipt_ref',o->>'property_ref',o->>'task_ref',o->>'contribution_ref',o->>'agent_code',o->>'reference');
 title_value:=coalesce(o->>'title',o->>'name',o->>'full_name',o->>'description',o->>'display_name');
 IF TG_TABLE_NAME='clients' AND nullif(o->>'photo_path','') IS NOT NULL THEN objs:=jsonb_build_array(jsonb_build_object('bucket','client-photos','path',o->>'photo_path'));
 ELSIF TG_TABLE_NAME='agents' THEN
  IF nullif(o->>'photo_path','') IS NOT NULL THEN objs:=objs||jsonb_build_array(jsonb_build_object('bucket','kalexi-vault','path',o->>'photo_path')); END IF;
  IF nullif(o->>'signature_path','') IS NOT NULL THEN objs:=objs||jsonb_build_array(jsonb_build_object('bucket','kalexi-vault','path',o->>'signature_path')); END IF;
 ELSIF TG_TABLE_NAME IN ('documents','document_versions') AND nullif(o->>'storage_path','') IS NOT NULL THEN objs:=jsonb_build_array(jsonb_build_object('bucket','kalexi-vault','path',o->>'storage_path'));
 ELSIF TG_TABLE_NAME='media' AND nullif(o->>'storage_path','') IS NOT NULL THEN objs:=jsonb_build_array(jsonb_build_object('bucket','kalexi-vault','path',o->>'storage_path'));
 ELSIF TG_TABLE_NAME='brand_templates' AND nullif(o->>'signature_path','') IS NOT NULL THEN objs:=jsonb_build_array(jsonb_build_object('bucket','kalexi-vault','path',o->>'signature_path'));
 ELSIF TG_TABLE_NAME='property_files' THEN
  IF nullif(o->>'storage_path','') IS NOT NULL THEN objs:=objs||jsonb_build_array(jsonb_build_object('bucket','property-files','path',o->>'storage_path')); END IF;
  IF nullif(o->>'website_public_path','') IS NOT NULL THEN objs:=objs||jsonb_build_array(jsonb_build_object('bucket','kalexi-property-public','path',o->>'website_public_path')); END IF;
 END IF;
 IF TG_TABLE_NAME='documents' THEN
  SELECT coalesce(jsonb_agg(jsonb_build_object('bucket','kalexi-vault','path',storage_path)),'[]'::jsonb) INTO extra
  FROM public.document_versions WHERE document_id=rid AND nullif(storage_path,'') IS NOT NULL;
  objs:=objs||extra;
 END IF;
 INSERT INTO public.archive_records(entity_type,entity_id,entity_ref,title,original_created_at,original_created_by,previous_status,reason,archived_by,created_by,archived_at,state,snapshot)
 VALUES(TG_TABLE_NAME,rid,ref,title_value,nullif(o->>'created_at','')::timestamptz,nullif(o->>'created_by','')::uuid,o->>'status',archive_reason_value,actor,actor,NEW.archived_at,'archived',jsonb_build_object('record',o,'storage_objects',objs));
 INSERT INTO public.audit_logs(actor_id,actor_email,action,entity_type,entity_id,previous_value,new_value,metadata)
 VALUES(actor,actor_email,'record.archived',TG_TABLE_NAME,rid::text,o,jsonb_build_object('archived_at',NEW.archived_at,'reason',archive_reason_value),jsonb_build_object('source','database_archive_trigger'));
 RETURN NEW;
END; $$;

CREATE OR REPLACE FUNCTION public.archive_instead_of_delete()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,auth,pg_temp
AS $$
DECLARE set_clause text:='archived_at=now()'; has_archived_by boolean; has_archive_reason boolean;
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
 UPDATE public.archive_records SET state='restored',restored_by=auth.uid(),restored_at=now(),restore_reason=btrim(_reason),updated_at=now() WHERE id=_archive_id;
 INSERT INTO public.audit_logs(actor_id,action,entity_type,entity_id,previous_value,new_value,metadata)
 VALUES(auth.uid(),'archive.restored',a.entity_type,a.entity_id::text,jsonb_build_object('state','archived'),jsonb_build_object('state','restored','reason',btrim(_reason)),jsonb_build_object('archive_id',_archive_id));
 RETURN jsonb_build_object('success',true,'entity_type',a.entity_type,'entity_id',a.entity_id);
END; $$;

CREATE OR REPLACE FUNCTION public.purge_expired_archive_record(_archive_id uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp
AS $$
DECLARE a public.archive_records%ROWTYPE;
BEGIN
 SELECT * INTO a FROM public.archive_records WHERE id=_archive_id AND state='archived' FOR UPDATE;
 IF NOT FOUND THEN RETURN jsonb_build_object('success',false,'reason','not_found'); END IF;
 IF a.archived_at>now()-interval '30 days' THEN RAISE EXCEPTION '30-day retention period is not complete'; END IF;
 IF a.entity_type !~ '^[a-z_][a-z0-9_]*$' OR NOT EXISTS(SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name=a.entity_type AND column_name='archived_at') THEN RAISE EXCEPTION 'Ineligible archive type'; END IF;
 PERFORM set_config('kalexi.permanent_delete','on',true);
 EXECUTE format('DELETE FROM public.%I WHERE id=$1 AND archived_at IS NOT NULL',a.entity_type) USING a.entity_id;
 INSERT INTO public.audit_logs(action,entity_type,entity_id,previous_value,new_value,metadata)
 VALUES('archive.permanently_deleted',a.entity_type,a.entity_id::text,a.snapshot,jsonb_build_object('deleted_at',now()),jsonb_build_object('retention_days',30,'archive_id',_archive_id));
 DELETE FROM public.archive_records WHERE id=_archive_id;
 RETURN jsonb_build_object('success',true,'entity_type',a.entity_type,'entity_id',a.entity_id);
END; $$;

CREATE OR REPLACE FUNCTION public.notify_task_assignment()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp
AS $$
DECLARE due_text text; assignment_changed boolean:=false; followup_changed boolean:=false;
BEGIN
 IF NEW.assigned_to IS NULL OR NEW.archived_at IS NOT NULL OR NEW.status='completed' THEN RETURN NEW; END IF;
 IF TG_OP='INSERT' THEN assignment_changed:=true;
 ELSE assignment_changed:=OLD.assigned_to IS DISTINCT FROM NEW.assigned_to; followup_changed:=OLD.next_follow_up_at IS DISTINCT FROM NEW.next_follow_up_at; END IF;
 due_text:=CASE WHEN NEW.next_follow_up_at IS NOT NULL THEN ' Next follow-up: '||to_char(NEW.next_follow_up_at AT TIME ZONE 'Africa/Kampala','DD Mon YYYY HH24:MI')||'.'
   WHEN NEW.due_date IS NOT NULL THEN ' Due: '||to_char(NEW.due_date,'DD Mon YYYY')||'.' ELSE '' END;
 IF assignment_changed THEN
  INSERT INTO public.notifications(user_id,title,body,link,source_key)
  VALUES(NEW.assigned_to,'New Kalexi responsibility assigned',NEW.title||due_text,'/follow-up-centre','task-assigned:'||NEW.id::text||':'||NEW.assigned_to::text)
  ON CONFLICT(source_key) WHERE source_key IS NOT NULL DO NOTHING;
 ELSIF followup_changed AND NEW.next_follow_up_at IS NOT NULL THEN
  INSERT INTO public.notifications(user_id,title,body,link,source_key)
  VALUES(NEW.assigned_to,'Kalexi follow-up rescheduled',NEW.title||due_text,'/follow-up-centre','task-rescheduled:'||NEW.id::text||':'||extract(epoch from NEW.next_follow_up_at)::bigint::text)
  ON CONFLICT(source_key) WHERE source_key IS NOT NULL DO NOTHING;
 END IF;
 RETURN NEW;
END; $$;

CREATE OR REPLACE FUNCTION public.permanently_delete_archived_record(_archive_id uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,auth,pg_temp
AS $$ BEGIN RAISE EXCEPTION 'Manual permanent deletion is disabled. Records are purged automatically only after the mandatory 30-day retention period.'; END; $$;

REVOKE ALL ON FUNCTION public.capture_archive_snapshot() FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.archive_instead_of_delete() FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.notify_task_assignment() FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.notify_due_followups() FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.purge_expired_archive_record(uuid) FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.permanently_delete_archived_record(uuid) FROM PUBLIC,anon,authenticated,service_role;

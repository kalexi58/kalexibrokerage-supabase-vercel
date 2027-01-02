-- Extend the mandatory archive lifecycle to digital agent records.
ALTER TABLE public.agents
  ADD COLUMN IF NOT EXISTS archived_at timestamptz,
  ADD COLUMN IF NOT EXISTS archived_by uuid REFERENCES auth.users(id),
  ADD COLUMN IF NOT EXISTS archive_reason text;

CREATE INDEX IF NOT EXISTS agents_archive_retention_idx
  ON public.agents (archived_at) WHERE archived_at IS NOT NULL;

DROP POLICY IF EXISTS agents_archive_update ON public.agents;
CREATE POLICY agents_archive_update ON public.agents
  FOR UPDATE TO authenticated
  USING (public.has_permission(auth.uid(), 'agents.manage'))
  WITH CHECK (public.has_permission(auth.uid(), 'agents.manage'));

DROP TRIGGER IF EXISTS archive_instead_of_delete_before_delete ON public.agents;
CREATE TRIGGER archive_instead_of_delete_before_delete
  BEFORE DELETE ON public.agents
  FOR EACH ROW EXECUTE FUNCTION public.archive_instead_of_delete();

DROP TRIGGER IF EXISTS capture_archive_snapshot_after_update ON public.agents;
CREATE TRIGGER capture_archive_snapshot_after_update
  AFTER UPDATE ON public.agents
  FOR EACH ROW EXECUTE FUNCTION public.capture_archive_snapshot();

CREATE OR REPLACE FUNCTION public.capture_archive_snapshot()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'auth', 'pg_temp'
AS $function$
DECLARE
  v_old jsonb := to_jsonb(OLD);
  v_new jsonb := to_jsonb(NEW);
  v_objects jsonb := '[]'::jsonb;
  v_extra jsonb := '[]'::jsonb;
  v_id uuid := (to_jsonb(OLD)->>'id')::uuid;
  v_actor uuid := coalesce(auth.uid(), nullif(to_jsonb(NEW)->>'archived_by','')::uuid);
  v_ref text;
  v_title text;
BEGIN
  IF OLD.archived_at IS NOT NULL OR NEW.archived_at IS NULL THEN RETURN NEW; END IF;
  v_ref := coalesce(v_old->>'client_ref',v_old->>'deal_ref',v_old->>'objective_ref',v_old->>'invoice_ref',v_old->>'receipt_ref',v_old->>'property_ref',v_old->>'task_ref',v_old->>'contribution_ref',v_old->>'agent_code',v_old->>'reference');
  v_title := coalesce(v_old->>'title',v_old->>'name',v_old->>'full_name',v_old->>'description',v_old->>'display_name');
  IF TG_TABLE_NAME='clients' AND nullif(v_old->>'photo_path','') IS NOT NULL THEN
    v_objects := jsonb_build_array(jsonb_build_object('bucket','client-photos','path',v_old->>'photo_path'));
  ELSIF TG_TABLE_NAME='agents' THEN
    IF nullif(v_old->>'photo_path','') IS NOT NULL THEN v_objects := v_objects || jsonb_build_array(jsonb_build_object('bucket','kalexi-vault','path',v_old->>'photo_path')); END IF;
    IF nullif(v_old->>'signature_path','') IS NOT NULL THEN v_objects := v_objects || jsonb_build_array(jsonb_build_object('bucket','kalexi-vault','path',v_old->>'signature_path')); END IF;
  ELSIF TG_TABLE_NAME IN ('documents','document_versions') AND nullif(v_old->>'storage_path','') IS NOT NULL THEN
    v_objects := jsonb_build_array(jsonb_build_object('bucket','kalexi-vault','path',v_old->>'storage_path'));
  ELSIF TG_TABLE_NAME='media' AND nullif(v_old->>'storage_path','') IS NOT NULL THEN
    v_objects := jsonb_build_array(jsonb_build_object('bucket','kalexi-vault','path',v_old->>'storage_path'));
  ELSIF TG_TABLE_NAME='brand_templates' AND nullif(v_old->>'signature_path','') IS NOT NULL THEN
    v_objects := jsonb_build_array(jsonb_build_object('bucket','kalexi-vault','path',v_old->>'signature_path'));
  ELSIF TG_TABLE_NAME='property_files' THEN
    IF nullif(v_old->>'storage_path','') IS NOT NULL THEN v_objects := v_objects || jsonb_build_array(jsonb_build_object('bucket','property-files','path',v_old->>'storage_path')); END IF;
    IF nullif(v_old->>'website_public_path','') IS NOT NULL THEN v_objects := v_objects || jsonb_build_array(jsonb_build_object('bucket','kalexi-property-public','path',v_old->>'website_public_path')); END IF;
  END IF;
  IF TG_TABLE_NAME='documents' THEN
    SELECT coalesce(jsonb_agg(jsonb_build_object('bucket','kalexi-vault','path',dv.storage_path)),'[]'::jsonb)
      INTO v_extra FROM public.document_versions dv WHERE dv.document_id=v_id AND nullif(dv.storage_path,'') IS NOT NULL;
    v_objects := v_objects || v_extra;
  END IF;
  INSERT INTO public.archive_records(entity_type,entity_id,entity_ref,title,original_created_at,original_created_by,previous_status,reason,archived_by,created_by,archived_at,state,snapshot)
  VALUES(TG_TABLE_NAME,v_id,v_ref,v_title,nullif(v_old->>'created_at','')::timestamptz,nullif(v_old->>'created_by','')::uuid,v_old->>'status',coalesce(nullif(v_new->>'archive_reason',''),'Deleted or archived by an authorised user'),v_actor,v_actor,NEW.archived_at,'archived',jsonb_build_object('record',v_old,'storage_objects',v_objects));
  RETURN NEW;
END;
$function$;

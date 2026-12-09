ALTER TABLE public.documents
  ADD COLUMN IF NOT EXISTS source_table text,
  ADD COLUMN IF NOT EXISTS source_record_id uuid,
  ADD COLUMN IF NOT EXISTS source_field text,
  ADD COLUMN IF NOT EXISTS source_bucket text;

CREATE UNIQUE INDEX IF NOT EXISTS documents_source_index_uidx
  ON public.documents (source_table, source_record_id, source_field)
  WHERE source_record_id IS NOT NULL;

DROP POLICY IF EXISTS documents_view ON public.documents;
CREATE POLICY documents_view ON public.documents
  FOR SELECT TO authenticated
  USING (
    has_permission(auth.uid(), 'documents.view'::text)
    AND (
      confidential = false
      OR has_role(auth.uid(), 'super_admin'::app_role)
      OR has_role(auth.uid(), 'management'::app_role)
    )
  );

CREATE OR REPLACE FUNCTION public.upsert_vault_document_index(
  p_source_table text,
  p_source_record_id uuid,
  p_source_field text,
  p_storage_path text,
  p_storage_bucket text,
  p_title text,
  p_document_type text,
  p_parent_type text,
  p_parent_id uuid,
  p_mime_type text,
  p_size_bytes bigint,
  p_confidential boolean,
  p_created_by uuid
) RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF p_storage_path IS NULL OR btrim(p_storage_path) = '' OR p_parent_id IS NULL THEN
    RETURN;
  END IF;

  INSERT INTO public.documents (
    title, document_type, storage_path, mime_type, size_bytes,
    parent_type, parent_id, verification_status, confidential,
    version, status, created_by, source_table, source_record_id,
    source_field, source_bucket
  ) VALUES (
    coalesce(nullif(btrim(p_title), ''), p_source_field),
    coalesce(nullif(p_document_type, ''), 'other'),
    p_storage_path, p_mime_type, p_size_bytes,
    p_parent_type, p_parent_id, 'unverified', coalesce(p_confidential, false),
    1, 'active', CASE WHEN coalesce(p_confidential, false) THEN NULL ELSE p_created_by END,
    p_source_table, p_source_record_id, p_source_field, p_storage_bucket
  )
  ON CONFLICT (source_table, source_record_id, source_field)
    WHERE source_record_id IS NOT NULL
  DO UPDATE SET
    title = EXCLUDED.title,
    document_type = EXCLUDED.document_type,
    storage_path = EXCLUDED.storage_path,
    mime_type = EXCLUDED.mime_type,
    size_bytes = EXCLUDED.size_bytes,
    parent_type = EXCLUDED.parent_type,
    parent_id = EXCLUDED.parent_id,
    confidential = EXCLUDED.confidential,
    source_bucket = EXCLUDED.source_bucket,
    archived_at = NULL,
    archived_by = NULL,
    archive_reason = NULL,
    status = 'active',
    updated_at = now();
END;
$$;

CREATE OR REPLACE FUNCTION public.index_vault_source_file()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v jsonb := to_jsonb(NEW);
  v_id uuid := (to_jsonb(NEW)->>'id')::uuid;
  v_parent_id uuid;
  v_parent_type text;
  v_creator uuid;
  v_mime text;
  v_size bigint;
  v_archived_at timestamptz;
BEGIN
  v_parent_id := coalesce(
    nullif(v->>'property_id', '')::uuid,
    nullif(v->>'partnership_id', '')::uuid,
    nullif(v->>'site_id', '')::uuid,
    nullif(v->>'agent_id', '')::uuid,
    nullif(v->>'document_id', '')::uuid,
    nullif(v->>'parent_id', '')::uuid,
    v_id
  );
  v_creator := nullif(coalesce(v->>'uploaded_by', v->>'created_by', v->>'changed_by'), '')::uuid;
  v_mime := nullif(coalesce(v->>'mime_type', v->>'attachment_mime'), '');
  v_size := nullif(coalesce(v->>'file_size_bytes', v->>'byte_size', v->>'size_bytes', v->>'attachment_size'), '')::bigint;
  v_archived_at := nullif(v->>'archived_at', '')::timestamptz;

  IF v_archived_at IS NOT NULL THEN
    UPDATE public.documents
       SET archived_at = v_archived_at,
           archive_reason = coalesce(v->>'archive_reason', 'Source record archived'),
           status = 'archived',
           updated_at = now()
     WHERE source_table = TG_TABLE_NAME
       AND source_record_id = v_id;
    RETURN NEW;
  END IF;

  CASE TG_TABLE_NAME
    WHEN 'agent_applications' THEN
      PERFORM public.upsert_vault_document_index(TG_TABLE_NAME,v_id,'photo_path',v->>'photo_path','kalexi-vault','Agent application passport photo','identification','agent_application',v_id,v_mime,NULL,true,NULL);
      PERFORM public.upsert_vault_document_index(TG_TABLE_NAME,v_id,'id_front_path',v->>'id_front_path','kalexi-vault','Agent application ID front','identification','agent_application',v_id,v_mime,NULL,true,NULL);
      PERFORM public.upsert_vault_document_index(TG_TABLE_NAME,v_id,'id_back_path',v->>'id_back_path','kalexi-vault','Agent application ID back','identification','agent_application',v_id,v_mime,NULL,true,NULL);
    WHEN 'agents' THEN
      PERFORM public.upsert_vault_document_index(TG_TABLE_NAME,v_id,'photo_path',v->>'photo_path','kalexi-vault','Agent identity photo','identification','agent',v_id,v_mime,NULL,true,NULL);
    WHEN 'clients' THEN
      PERFORM public.upsert_vault_document_index(TG_TABLE_NAME,v_id,'photo_path',v->>'photo_path','client-photos','Client identity photo','identification','client',v_id,v_mime,NULL,true,NULL);
    WHEN 'agent_photo_history' THEN
      PERFORM public.upsert_vault_document_index(TG_TABLE_NAME,v_id,'previous_photo_path',v->>'previous_photo_path','kalexi-vault','Previous agent ID photo','identification','agent',v_parent_id,'image/jpeg',NULL,true,NULL);
      PERFORM public.upsert_vault_document_index(TG_TABLE_NAME,v_id,'replacement_photo_path',v->>'replacement_photo_path','kalexi-vault','Replacement agent ID photo','identification','agent',v_parent_id,'image/jpeg',NULL,true,NULL);
    WHEN 'media' THEN
      v_parent_type := coalesce(v->>'parent_type','record');
      PERFORM public.upsert_vault_document_index(TG_TABLE_NAME,v_id,'storage_path',v->>'storage_path','kalexi-vault',coalesce(v->>'caption',v->>'media_ref','Record media'),coalesce(v->>'media_type','media'),v_parent_type,v_parent_id,v_mime,v_size,false,v_creator);
    WHEN 'property_files' THEN
      PERFORM public.upsert_vault_document_index(TG_TABLE_NAME,v_id,'storage_path',v->>'storage_path','property-files',coalesce(v->>'display_name','Property file'),coalesce(v->>'category','property_file'),'property',v_parent_id,v_mime,v_size,false,v_creator);
    WHEN 'land_watch_evidence' THEN
      PERFORM public.upsert_vault_document_index(TG_TABLE_NAME,v_id,'storage_path',v->>'storage_path','land-watch-evidence',coalesce(v->>'file_name','Land Watch evidence'),coalesce(v->>'evidence_type','evidence'),'land_watch_site',v_parent_id,v_mime,v_size,false,v_creator);
    WHEN 'partnership_documents' THEN
      PERFORM public.upsert_vault_document_index(TG_TABLE_NAME,v_id,'storage_path',v->>'storage_path','partnership-documents',coalesce(v->>'file_name','Partnership document'),coalesce(v->>'document_type','other'),'partnership',v_parent_id,v_mime,v_size,true,v_creator);
    WHEN 'document_versions' THEN
      PERFORM public.upsert_vault_document_index(TG_TABLE_NAME,v_id,'storage_path',v->>'storage_path','kalexi-vault','Document version '||coalesce(v->>'version',''), 'document_version','document',v_parent_id,v_mime,v_size,false,v_creator);
  END CASE;

  RETURN NEW;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.upsert_vault_document_index(text,uuid,text,text,text,text,text,text,uuid,text,bigint,boolean,uuid) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.index_vault_source_file() FROM PUBLIC, anon, authenticated;

DO $$
DECLARE
  t text;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'agent_applications','agents','clients','agent_photo_history','media',
    'property_files','land_watch_evidence','partnership_documents','document_versions'
  ] LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS index_vault_file_after_write ON public.%I', t);
    EXECUTE format(
      'CREATE TRIGGER index_vault_file_after_write AFTER INSERT OR UPDATE ON public.%I FOR EACH ROW EXECUTE FUNCTION public.index_vault_source_file()',
      t
    );
  END LOOP;
END;
$$;

UPDATE public.agent_applications SET photo_path = photo_path WHERE photo_path IS NOT NULL OR id_front_path IS NOT NULL OR id_back_path IS NOT NULL;
UPDATE public.agents SET photo_path = photo_path WHERE photo_path IS NOT NULL;
UPDATE public.clients SET photo_path = photo_path WHERE photo_path IS NOT NULL;
UPDATE public.agent_photo_history SET previous_photo_path = previous_photo_path WHERE previous_photo_path IS NOT NULL OR replacement_photo_path IS NOT NULL;
UPDATE public.media SET storage_path = storage_path WHERE storage_path IS NOT NULL;
DO $$
DECLARE r record;
BEGIN
  FOR r IN SELECT id, property_id, display_name, storage_path, mime_type, byte_size, uploaded_by
             FROM public.property_files
            WHERE storage_path IS NOT NULL AND archived_at IS NULL
  LOOP
    PERFORM public.upsert_vault_document_index(
      'property_files', r.id, 'storage_path', r.storage_path, 'property-files',
      coalesce(r.display_name, 'Property file'), 'property_file', 'property', r.property_id,
      r.mime_type, r.byte_size, false, r.uploaded_by
    );
  END LOOP;
END;
$$;
UPDATE public.land_watch_evidence SET storage_path = storage_path WHERE storage_path IS NOT NULL;
UPDATE public.partnership_documents SET storage_path = storage_path WHERE storage_path IS NOT NULL;
UPDATE public.document_versions SET storage_path = storage_path WHERE storage_path IS NOT NULL;

DO $$
DECLARE
  a record;
  v_record jsonb;
  v_objects jsonb;
  v_versions jsonb;
BEGIN
  FOR a IN SELECT id, entity_type, entity_id FROM public.archive_records
           WHERE state = 'archived' AND snapshot IS NULL
  LOOP
    IF a.entity_type !~ '^[a-z_][a-z0-9_]*$' OR NOT EXISTS (
      SELECT 1 FROM information_schema.tables
      WHERE table_schema='public' AND table_name=a.entity_type
    ) THEN
      CONTINUE;
    END IF;

    EXECUTE format('SELECT to_jsonb(t) FROM public.%I t WHERE id = $1', a.entity_type)
      INTO v_record USING a.entity_id;
    IF v_record IS NULL THEN
      CONTINUE;
    END IF;

    v_objects := '[]'::jsonb;
    IF a.entity_type = 'documents' AND nullif(v_record->>'storage_path','') IS NOT NULL THEN
      v_objects := jsonb_build_array(jsonb_build_object('bucket','kalexi-vault','path',v_record->>'storage_path'));
      SELECT coalesce(jsonb_agg(jsonb_build_object('bucket','kalexi-vault','path',dv.storage_path)), '[]'::jsonb)
        INTO v_versions
        FROM public.document_versions dv
       WHERE dv.document_id = a.entity_id;
      v_objects := v_objects || v_versions;
    ELSIF a.entity_type = 'media' AND nullif(v_record->>'storage_path','') IS NOT NULL THEN
      v_objects := jsonb_build_array(jsonb_build_object('bucket','kalexi-vault','path',v_record->>'storage_path'));
    ELSIF a.entity_type = 'clients' AND nullif(v_record->>'photo_path','') IS NOT NULL THEN
      v_objects := jsonb_build_array(jsonb_build_object('bucket','client-photos','path',v_record->>'photo_path'));
    END IF;

    UPDATE public.archive_records
       SET snapshot = jsonb_build_object('record',v_record,'storage_objects',v_objects),
           updated_at = now()
     WHERE id = a.id;
  END LOOP;
END;
$$;

CREATE INDEX IF NOT EXISTS archive_records_retention_idx
  ON public.archive_records (archived_at)
  WHERE state = 'archived';

CREATE TABLE IF NOT EXISTS public.archive_retention_config (
  id boolean PRIMARY KEY DEFAULT true CHECK (id = true),
  token text NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.archive_retention_config ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.archive_retention_config FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.archive_retention_config TO service_role;
INSERT INTO public.archive_retention_config (id, token)
VALUES (true, replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''))
ON CONFLICT (id) DO NOTHING;

DO $$
DECLARE
  existing_job bigint;
BEGIN
  SELECT jobid INTO existing_job FROM cron.job WHERE jobname = 'kalexi-archive-retention-daily' LIMIT 1;
  IF existing_job IS NOT NULL THEN
    PERFORM cron.unschedule(existing_job);
  END IF;

  PERFORM cron.schedule(
    'kalexi-archive-retention-daily',
    '0 2 * * *',
    $job$
      SELECT net.http_post(
        url := 'https://dtgtwayfdnwtphwgcymb.supabase.co/functions/v1/kalexi-archive-retention',
        headers := jsonb_build_object(
          'Content-Type','application/json',
          'x-kalexi-retention-token',(SELECT token FROM public.archive_retention_config WHERE id = true)
        ),
        body := '{}'::jsonb
      );
    $job$
  );
END;
$$;

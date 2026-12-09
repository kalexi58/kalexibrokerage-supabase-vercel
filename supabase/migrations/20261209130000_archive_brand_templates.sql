ALTER TABLE public.brand_templates
  ADD COLUMN IF NOT EXISTS status text NOT NULL DEFAULT 'active',
  ADD COLUMN IF NOT EXISTS archived_at timestamptz,
  ADD COLUMN IF NOT EXISTS archived_by uuid,
  ADD COLUMN IF NOT EXISTS archive_reason text;

CREATE INDEX IF NOT EXISTS brand_templates_archived_idx
  ON public.brand_templates (archived_at)
  WHERE archived_at IS NOT NULL;

CREATE OR REPLACE FUNCTION public.index_brand_template_signature()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF NEW.archived_at IS NOT NULL THEN
    UPDATE public.documents
       SET archived_at = NEW.archived_at,
           archive_reason = coalesce(NEW.archive_reason, 'Brand template archived'),
           status = 'archived',
           updated_at = now()
     WHERE source_table = 'brand_templates'
       AND source_record_id = NEW.id;
  ELSE
    PERFORM public.upsert_vault_document_index(
      'brand_templates', NEW.id, 'signature_path', NEW.signature_path,
      'kalexi-vault', 'Brand template signature: ' || NEW.name,
      'signature', 'brand_template', NEW.id, 'image/png', NULL, false, NEW.created_by
    );
  END IF;
  RETURN NEW;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.index_brand_template_signature() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS index_brand_template_signature_after_write ON public.brand_templates;
CREATE TRIGGER index_brand_template_signature_after_write
AFTER INSERT OR UPDATE ON public.brand_templates
FOR EACH ROW EXECUTE FUNCTION public.index_brand_template_signature();

DO $$
DECLARE r record;
BEGIN
  FOR r IN SELECT id, name, signature_path, created_by
             FROM public.brand_templates
            WHERE signature_path IS NOT NULL AND archived_at IS NULL
  LOOP
    PERFORM public.upsert_vault_document_index(
      'brand_templates', r.id, 'signature_path', r.signature_path,
      'kalexi-vault', 'Brand template signature: ' || r.name,
      'signature', 'brand_template', r.id, 'image/png', NULL, false, r.created_by
    );
  END LOOP;
END;
$$;

CREATE OR REPLACE FUNCTION public.capture_property_file_archive()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_objects jsonb;
BEGIN
  IF OLD.archived_at IS NULL AND NEW.archived_at IS NOT NULL THEN
    SELECT coalesce(
      jsonb_agg(jsonb_build_object('bucket', x.bucket, 'path', x.path)),
      '[]'::jsonb
    )
    INTO v_objects
    FROM (VALUES
      ('property-files'::text, OLD.storage_path),
      ('kalexi-property-public'::text, OLD.website_public_path)
    ) AS x(bucket, path)
    WHERE x.path IS NOT NULL AND btrim(x.path) <> '';

    INSERT INTO public.archive_records (
      entity_type, entity_id, entity_ref, title, previous_status, reason,
      archived_by, created_by, archived_at, state, snapshot
    ) VALUES (
      'property_files', NEW.id, NEW.id::text, OLD.display_name, NULL,
      'Removed from property record', NEW.archived_by, NEW.archived_by,
      NEW.archived_at, 'archived',
      jsonb_build_object('record', to_jsonb(OLD), 'storage_objects', v_objects)
    );
  END IF;
  RETURN NEW;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.capture_property_file_archive() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS capture_property_file_archive_after_update ON public.property_files;
CREATE TRIGGER capture_property_file_archive_after_update
AFTER UPDATE OF archived_at ON public.property_files
FOR EACH ROW EXECUTE FUNCTION public.capture_property_file_archive();

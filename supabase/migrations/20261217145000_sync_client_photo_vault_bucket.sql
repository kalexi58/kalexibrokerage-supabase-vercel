CREATE OR REPLACE FUNCTION public.sync_client_photo_vault_bucket()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_bucket text;
BEGIN
  IF NEW.photo_path IS NULL OR btrim(NEW.photo_path) = '' THEN
    RETURN NEW;
  END IF;

  v_bucket := CASE
    WHEN NEW.photo_path LIKE 'pending/%' THEN 'client-registration-attachments'
    ELSE 'client-photos'
  END;

  PERFORM public.upsert_vault_document_index(
    'clients',
    NEW.id,
    'photo_path',
    NEW.photo_path,
    v_bucket,
    'Client identity photo',
    'identification',
    'client',
    NEW.id,
    NULL,
    NULL,
    true,
    NEW.registered_by
  );

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS zz_sync_client_photo_vault_bucket ON public.clients;
CREATE TRIGGER zz_sync_client_photo_vault_bucket
AFTER INSERT OR UPDATE ON public.clients
FOR EACH ROW
EXECUTE FUNCTION public.sync_client_photo_vault_bucket();
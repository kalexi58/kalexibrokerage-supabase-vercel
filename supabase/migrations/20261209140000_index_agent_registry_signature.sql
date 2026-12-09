CREATE OR REPLACE FUNCTION public.index_agent_registry_signature()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  PERFORM public.upsert_vault_document_index(
    'agent_registry', NEW.id, 'signature_path', NEW.signature_path,
    'kalexi-vault', 'Agent registry signature: ' || NEW.full_name,
    'signature', 'agent_registry', coalesce(NEW.linked_application_id, NEW.id),
    'image/png', NULL, true, NULL
  );
  RETURN NEW;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.index_agent_registry_signature() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS index_agent_registry_signature_after_write ON public.agent_registry;
CREATE TRIGGER index_agent_registry_signature_after_write
AFTER INSERT OR UPDATE ON public.agent_registry
FOR EACH ROW EXECUTE FUNCTION public.index_agent_registry_signature();

DO $$
DECLARE r record;
BEGIN
  FOR r IN SELECT id, linked_application_id, full_name, signature_path
             FROM public.agent_registry
            WHERE signature_path IS NOT NULL
  LOOP
    PERFORM public.upsert_vault_document_index(
      'agent_registry', r.id, 'signature_path', r.signature_path,
      'kalexi-vault', 'Agent registry signature: ' || r.full_name,
      'signature', 'agent_registry', coalesce(r.linked_application_id, r.id),
      'image/png', NULL, true, NULL
    );
  END LOOP;
END;
$$;

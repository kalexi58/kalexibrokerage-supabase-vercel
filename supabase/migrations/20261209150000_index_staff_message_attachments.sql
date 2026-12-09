CREATE OR REPLACE FUNCTION public.index_staff_message_attachment()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  PERFORM public.upsert_vault_document_index(
    'staff_messages', NEW.id, 'attachment_path', NEW.attachment_path,
    'kalexi-messenger', coalesce(NEW.attachment_name, 'Message attachment'),
    coalesce(NEW.message_type, 'message_attachment'), 'staff_message', NEW.id,
    NEW.attachment_mime, NEW.attachment_size, true, NULL
  );
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.remove_staff_message_vault_index()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  DELETE FROM public.documents
   WHERE source_table = 'staff_messages'
     AND source_record_id = OLD.id;
  RETURN OLD;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.index_staff_message_attachment() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.remove_staff_message_vault_index() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS index_staff_message_attachment_after_write ON public.staff_messages;
CREATE TRIGGER index_staff_message_attachment_after_write
AFTER INSERT OR UPDATE ON public.staff_messages
FOR EACH ROW EXECUTE FUNCTION public.index_staff_message_attachment();

DROP TRIGGER IF EXISTS remove_staff_message_vault_index_after_delete ON public.staff_messages;
CREATE TRIGGER remove_staff_message_vault_index_after_delete
AFTER DELETE ON public.staff_messages
FOR EACH ROW EXECUTE FUNCTION public.remove_staff_message_vault_index();

DO $$
DECLARE r record;
BEGIN
  FOR r IN SELECT id, attachment_path, attachment_name, message_type, attachment_mime, attachment_size
             FROM public.staff_messages
            WHERE attachment_path IS NOT NULL
              AND (expires_at IS NULL OR expires_at > now())
  LOOP
    PERFORM public.upsert_vault_document_index(
      'staff_messages', r.id, 'attachment_path', r.attachment_path,
      'kalexi-messenger', coalesce(r.attachment_name, 'Message attachment'),
      coalesce(r.message_type, 'message_attachment'), 'staff_message', r.id,
      r.attachment_mime, r.attachment_size, true, NULL
    );
  END LOOP;
END;
$$;

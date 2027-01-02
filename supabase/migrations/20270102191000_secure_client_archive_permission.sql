CREATE OR REPLACE FUNCTION public.archive_client(_client_id uuid, _reason text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'auth', 'pg_temp'
AS $function$
BEGIN
  IF auth.uid() IS NULL OR NOT public.has_permission(auth.uid(), 'clients.archive') THEN
    RAISE EXCEPTION 'You are not authorised to archive client records';
  END IF;
  IF nullif(btrim(_reason), '') IS NULL THEN
    RAISE EXCEPTION 'An archive reason is required';
  END IF;
  UPDATE public.clients
     SET archived_at = now(),
         archived_by = auth.uid(),
         archive_reason = btrim(_reason)
   WHERE id = _client_id AND archived_at IS NULL;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Client not found or already archived';
  END IF;
END;
$function$;
REVOKE ALL ON FUNCTION public.archive_client(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.archive_client(uuid, text) TO authenticated;
CREATE OR REPLACE FUNCTION public.permanently_delete_archived_record(_archive_id uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,auth,pg_temp
AS $$ BEGIN RAISE EXCEPTION 'Manual permanent deletion is disabled. Records are purged automatically only after the mandatory 30-day retention period.'; END; $$;
REVOKE ALL ON FUNCTION public.permanently_delete_archived_record(uuid) FROM PUBLIC,anon,authenticated,service_role;
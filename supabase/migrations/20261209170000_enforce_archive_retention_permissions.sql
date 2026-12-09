DROP POLICY IF EXISTS archive_records_delete ON public.archive_records;
REVOKE EXECUTE ON FUNCTION public.permanently_delete_archived_record(uuid) FROM PUBLIC, anon, authenticated;

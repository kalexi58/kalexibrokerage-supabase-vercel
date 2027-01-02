DO $$
DECLARE r record;
BEGIN
  FOR r IN
    SELECT table_name
      FROM information_schema.columns
     WHERE table_schema='public'
       AND column_name='archived_at'
       AND table_name <> 'archive_records'
  LOOP
    EXECUTE format('DROP POLICY IF EXISTS active_rows_exclude_archived ON public.%I', r.table_name);
    EXECUTE format(
      'CREATE POLICY active_rows_exclude_archived ON public.%I AS RESTRICTIVE FOR SELECT TO authenticated USING (archived_at IS NULL)',
      r.table_name
    );
  END LOOP;
END;
$$;
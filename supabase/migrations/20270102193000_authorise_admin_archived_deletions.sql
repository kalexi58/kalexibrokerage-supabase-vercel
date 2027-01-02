DO $$
DECLARE r record;
BEGIN
  FOR r IN
    SELECT c.table_name
      FROM information_schema.columns c
     WHERE c.table_schema='public'
       AND c.column_name='archived_at'
       AND c.table_name <> 'archive_records'
       AND EXISTS (
         SELECT 1 FROM information_schema.triggers t
          WHERE t.trigger_schema='public'
            AND t.event_object_table=c.table_name
            AND t.trigger_name='archive_instead_of_delete_before_delete'
       )
  LOOP
    EXECUTE format('DROP POLICY IF EXISTS authorised_archive_delete ON public.%I', r.table_name);
    EXECUTE format(
      'CREATE POLICY authorised_archive_delete ON public.%I FOR DELETE TO authenticated USING (public.has_role(auth.uid(), ''super_admin''::public.app_role) OR public.has_role(auth.uid(), ''management''::public.app_role))',
      r.table_name
    );
  END LOOP;
END;
$$;
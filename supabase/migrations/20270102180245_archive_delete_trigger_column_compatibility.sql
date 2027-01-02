
ALTER TABLE public.company_investments ADD COLUMN IF NOT EXISTS archived_by uuid REFERENCES auth.users(id);
ALTER TABLE public.company_investments ADD COLUMN IF NOT EXISTS archive_reason text;
ALTER TABLE public.strategic_ideas ADD COLUMN IF NOT EXISTS archived_by uuid REFERENCES auth.users(id);
ALTER TABLE public.strategic_ideas ADD COLUMN IF NOT EXISTS archive_reason text;
ALTER TABLE public.property_files ADD COLUMN IF NOT EXISTS archive_reason text;
GRANT USAGE, SELECT ON SEQUENCE public.employee_ref_seq TO authenticated;
GRANT USAGE, SELECT ON SEQUENCE public.founder_contribution_ref_seq TO authenticated;
CREATE OR REPLACE FUNCTION public.archive_instead_of_delete()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,auth,pg_temp
AS $$
DECLARE set_clause text:='archived_at=now()'; has_archived_by boolean; has_archive_reason boolean;
BEGIN
 IF current_setting('kalexi.permanent_delete',true)='on' THEN RETURN OLD; END IF;
 IF OLD.archived_at IS NOT NULL THEN RETURN NULL; END IF;
 SELECT EXISTS(SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name=TG_TABLE_NAME AND column_name='archived_by') INTO has_archived_by;
 SELECT EXISTS(SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name=TG_TABLE_NAME AND column_name='archive_reason') INTO has_archive_reason;
 IF has_archived_by THEN set_clause:=set_clause||', archived_by=coalesce(auth.uid(),archived_by)'; END IF;
 IF has_archive_reason THEN set_clause:=set_clause||', archive_reason=coalesce(nullif(archive_reason, ''''),''Deleted by an authorised user'')'; END IF;
 EXECUTE format('UPDATE public.%I SET %s WHERE id=$1',TG_TABLE_NAME,set_clause) USING OLD.id;
 RETURN NULL;
END; $$;

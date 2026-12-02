DROP POLICY IF EXISTS maintenance_access_gate ON public.agent_notices;
DROP POLICY IF EXISTS agent_notices_view ON public.agent_notices;
DROP POLICY IF EXISTS agent_notices_manage ON public.agent_notices;

CREATE POLICY agent_notices_view
  ON public.agent_notices
  FOR SELECT
  TO authenticated
  USING (public.has_permission((SELECT auth.uid()), 'agents.view'));

CREATE POLICY agent_notices_manage
  ON public.agent_notices
  FOR INSERT
  TO authenticated
  WITH CHECK (
    public.has_permission((SELECT auth.uid()), 'agents.manage')
    AND (created_by IS NULL OR created_by = (SELECT auth.uid()))
  );

REVOKE ALL ON public.agent_notices FROM anon;
REVOKE UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER ON public.agent_notices FROM authenticated;
GRANT SELECT, INSERT ON public.agent_notices TO authenticated;
GRANT ALL ON public.agent_notices TO service_role;

ALTER TABLE public.agent_notices ENABLE ROW LEVEL SECURITY;
NOTIFY pgrst, 'reload schema';

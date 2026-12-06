-- Allow only explicitly authorized management users to approve their own finance submissions.
-- Super Admin already receives the full permission set through public.has_permission().
INSERT INTO public.role_permissions (role_key, permission)
VALUES ('management', 'finance.approve.self')
ON CONFLICT (role_key, permission) DO NOTHING;

DO $migration$
DECLARE
  v_definition text;
  v_old text;
  v_new text;
BEGIN
  -- Finance journal entries (including outgoing payments) remain pending until approval.
  SELECT pg_get_functiondef('public.review_finance_journal_entry(uuid,text,text)'::regprocedure)
    INTO v_definition;
  v_old := 'IF v_entry.created_by=v_actor THEN RAISE EXCEPTION ''You cannot approve or reject a journal you submitted.''; END IF;';
  v_new := 'IF v_entry.created_by=v_actor AND NOT public.has_permission(v_actor,''finance.approve.self'') THEN RAISE EXCEPTION ''Your role does not permit self-approval; an independent approver is required.''; END IF;';
  IF position(v_old IN v_definition) = 0 THEN
    RAISE EXCEPTION 'Expected journal self-approval guard was not found; migration stopped without changing the function.';
  END IF;
  EXECUTE replace(v_definition, v_old, v_new);

  -- Apply the same explicit policy to the separate transaction approval queue.
  SELECT pg_get_functiondef('public.review_finance_transaction(uuid,text,text)'::regprocedure)
    INTO v_definition;
  v_old := 'IF v_transaction.created_by = v_actor THEN RAISE EXCEPTION ''You cannot approve or reject a transaction you submitted.''; END IF;';
  v_new := 'IF v_transaction.created_by = v_actor AND NOT public.has_permission(v_actor,''finance.approve.self'') THEN RAISE EXCEPTION ''Your role does not permit self-approval; an independent approver is required.''; END IF;';
  IF position(v_old IN v_definition) = 0 THEN
    RAISE EXCEPTION 'Expected transaction self-approval guard was not found; migration stopped without changing the function.';
  END IF;
  EXECUTE replace(v_definition, v_old, v_new);
END;
$migration$;

-- Client lifecycle automation for Kalexi System.
-- Additive only: existing client, task, deal and communication records are preserved.

ALTER TABLE public.clients
  ADD COLUMN IF NOT EXISTS assigned_officer_id uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS closed_at timestamptz,
  ADD COLUMN IF NOT EXISTS closure_notes text;

ALTER TABLE public.tasks
  ADD COLUMN IF NOT EXISTS workflow_event_key text;

CREATE UNIQUE INDEX IF NOT EXISTS tasks_workflow_event_key_uidx
  ON public.tasks(workflow_event_key);

-- Existing clients receive their registering officer as the initial owner where possible.
UPDATE public.clients c
SET assigned_officer_id = c.registered_by
WHERE c.assigned_officer_id IS NULL
  AND c.registered_by IS NOT NULL
  AND EXISTS (
    SELECT 1 FROM public.profiles p
    WHERE p.id = c.registered_by AND p.status = 'active'
  );

CREATE INDEX IF NOT EXISTS clients_assigned_officer_id_idx
  ON public.clients(assigned_officer_id);

-- A new client immediately receives an accountable first-contact task.
CREATE OR REPLACE FUNCTION public.create_client_intake_task()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
SET row_security = off
AS $$
BEGIN
  INSERT INTO public.tasks (
    title, detail, client_id, assigned_to, due_date, status, created_by, workflow_event_key
  )
  VALUES (
    'Make first contact with ' || NEW.full_name,
    'New client ' || NEW.client_ref || ' has entered Kalexi. Contact the client, confirm the request, explain the next steps and record the outcome in the client file.',
    NEW.id,
    COALESCE(NEW.assigned_officer_id, NEW.registered_by),
    CURRENT_DATE + 1,
    'open',
    NEW.registered_by,
    'client-intake:' || NEW.id::text
  )
  ON CONFLICT (workflow_event_key) DO NOTHING;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS clients_create_intake_task ON public.clients;
CREATE TRIGGER clients_create_intake_task
AFTER INSERT ON public.clients
FOR EACH ROW
EXECUTE FUNCTION public.create_client_intake_task();

-- Recording a requirement creates a clear next action for the client owner.
CREATE OR REPLACE FUNCTION public.create_requirement_followup_task()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
SET row_security = off
AS $$
DECLARE
  v_owner uuid;
  v_client_ref text;
BEGIN
  SELECT COALESCE(c.assigned_officer_id, c.registered_by), c.client_ref
    INTO v_owner, v_client_ref
  FROM public.clients c
  WHERE c.id = NEW.client_id;

  INSERT INTO public.tasks (
    title, detail, client_id, assigned_to, due_date, status, created_by, workflow_event_key
  )
  VALUES (
    'Review requirement ' || NEW.requirement_ref,
    'Review and qualify "' || NEW.title || '" for client ' || COALESCE(v_client_ref, NEW.client_id::text) || '. Confirm specifications, budget, location and deadline, then record the next action.',
    NEW.client_id,
    v_owner,
    CURRENT_DATE + 1,
    'open',
    NEW.created_by,
    'requirement-intake:' || NEW.id::text
  )
  ON CONFLICT (workflow_event_key) DO NOTHING;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS client_requirements_create_followup ON public.client_requirements;
CREATE TRIGGER client_requirements_create_followup
AFTER INSERT ON public.client_requirements
FOR EACH ROW
EXECUTE FUNCTION public.create_requirement_followup_task();

-- Each new deal or actual stage change creates one follow-up, not duplicate tasks.
CREATE OR REPLACE FUNCTION public.create_deal_stage_followup_task()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
SET row_security = off
AS $$
DECLARE
  v_owner uuid;
  v_client_ref text;
BEGIN
  IF TG_OP = 'UPDATE' AND OLD.stage IS NOT DISTINCT FROM NEW.stage THEN
    RETURN NEW;
  END IF;

  IF NEW.client_id IS NOT NULL THEN
    SELECT COALESCE(NEW.assigned_to, c.assigned_officer_id, c.registered_by), c.client_ref
      INTO v_owner, v_client_ref
    FROM public.clients c
    WHERE c.id = NEW.client_id;
  ELSE
    v_owner := NEW.assigned_to;
  END IF;

  INSERT INTO public.tasks (
    title, detail, client_id, deal_id, assigned_to, due_date, status, created_by, workflow_event_key
  )
  VALUES (
    'Next action: ' || NEW.deal_ref || ' · ' || replace(NEW.stage, '_', ' '),
    'Deal "' || NEW.title || '" moved to stage "' || replace(NEW.stage, '_', ' ') || '". Update the client, complete the stage requirements and record the outcome.',
    NEW.client_id,
    NEW.id,
    v_owner,
    CURRENT_DATE + 2,
    'open',
    NEW.created_by,
    'deal-stage:' || NEW.id::text || ':' || NEW.stage
  )
  ON CONFLICT (workflow_event_key) DO NOTHING;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS deals_create_stage_followup ON public.deals;
CREATE TRIGGER deals_create_stage_followup
AFTER INSERT OR UPDATE OF stage ON public.deals
FOR EACH ROW
EXECUTE FUNCTION public.create_deal_stage_followup_task();

-- A verification case gets an assigned action as soon as it is opened.
CREATE OR REPLACE FUNCTION public.create_verification_followup_task()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
SET row_security = off
AS $$
DECLARE
  v_owner uuid;
  v_client_ref text;
BEGIN
  IF NEW.client_id IS NOT NULL THEN
    SELECT COALESCE(NEW.officer_id, c.assigned_officer_id, c.registered_by), c.client_ref
      INTO v_owner, v_client_ref
    FROM public.clients c
    WHERE c.id = NEW.client_id;
  ELSE
    v_owner := NEW.officer_id;
  END IF;

  INSERT INTO public.tasks (
    title, detail, client_id, assigned_to, due_date, status, created_by, workflow_event_key
  )
  VALUES (
    'Complete verification ' || NEW.case_ref,
    'Verification for ' || NEW.subject || ' is open. Review evidence, record findings and update the verification case.',
    NEW.client_id,
    v_owner,
    CURRENT_DATE + 2,
    'open',
    NEW.created_by,
    'verification-intake:' || NEW.id::text
  )
  ON CONFLICT (workflow_event_key) DO NOTHING;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS verifications_create_followup ON public.verifications;
CREATE TRIGGER verifications_create_followup
AFTER INSERT ON public.verifications
FOR EACH ROW
EXECUTE FUNCTION public.create_verification_followup_task();

-- Closing a client is a controlled final step. The database, not the UI,
-- enforces that required operational, risk and financial work is complete.
CREATE OR REPLACE FUNCTION public.close_client_record(
  p_client_id uuid,
  p_closure_notes text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
SET row_security = off
AS $$
DECLARE
  v_client public.clients%ROWTYPE;
  v_blockers text[] := ARRAY[]::text[];
  v_actor_email text;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Authentication is required to close a client.';
  END IF;

  IF NOT (
    public.has_permission(auth.uid(), 'clients.edit')
    OR public.has_role(auth.uid(), 'super_admin'::public.app_role)
  ) THEN
    RAISE EXCEPTION 'You do not have permission to close client records.';
  END IF;

  SELECT * INTO v_client
  FROM public.clients
  WHERE id = p_client_id AND archived_at IS NULL
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Client record was not found or is archived.';
  END IF;

  IF v_client.closed_at IS NOT NULL OR v_client.status = 'closed' THEN
    RETURN jsonb_build_object('closed', true, 'already_closed', true);
  END IF;

  IF lower(COALESCE(v_client.kyc_status, 'pending')) NOT IN ('verified', 'approved', 'complete', 'completed') THEN
    v_blockers := array_append(v_blockers, 'Client identity and KYC are not marked verified.');
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.tasks t
    WHERE t.client_id = p_client_id
      AND t.archived_at IS NULL
      AND lower(t.status) NOT IN ('completed', 'closed', 'cancelled')
  ) THEN
    v_blockers := array_append(v_blockers, 'There are outstanding client tasks or follow-ups.');
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.client_requirements r
    WHERE r.client_id = p_client_id
      AND r.archived_at IS NULL
      AND lower(r.status) NOT IN ('fulfilled', 'closed', 'cancelled')
  ) THEN
    v_blockers := array_append(v_blockers, 'One or more client requirements are still open.');
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.deals d
    WHERE d.client_id = p_client_id
      AND d.archived_at IS NULL
      AND lower(d.status) NOT IN ('closed', 'cancelled', 'completed')
  ) THEN
    v_blockers := array_append(v_blockers, 'One or more deals are still active.');
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.verifications v
    WHERE v.client_id = p_client_id
      AND v.archived_at IS NULL
      AND lower(v.status) NOT IN ('closed', 'approved', 'verified', 'completed', 'rejected')
  ) THEN
    v_blockers := array_append(v_blockers, 'One or more verification cases remain unresolved.');
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.risk_cases r
    WHERE r.client_id = p_client_id
      AND r.archived_at IS NULL
      AND lower(r.status) NOT IN ('closed', 'resolved', 'dismissed')
  ) THEN
    v_blockers := array_append(v_blockers, 'One or more risk cases remain unresolved.');
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.invoices i
    WHERE i.client_id = p_client_id
      AND lower(i.status) NOT IN ('paid', 'void', 'voided', 'cancelled', 'written_off', 'archived')
  ) THEN
    v_blockers := array_append(v_blockers, 'One or more client invoices remain unpaid or unsettled.');
  END IF;

  IF cardinality(v_blockers) > 0 THEN
    RAISE EXCEPTION 'Client cannot be closed: %', array_to_string(v_blockers, ' ');
  END IF;

  UPDATE public.clients
  SET status = 'closed',
      closed_at = now(),
      closure_notes = NULLIF(trim(COALESCE(p_closure_notes, '')), ''),
      updated_at = now()
  WHERE id = p_client_id;

  SELECT email INTO v_actor_email
  FROM public.profiles
  WHERE id = auth.uid();

  INSERT INTO public.audit_logs (
    actor_id, actor_email, action, entity_type, entity_id, new_value, metadata
  )
  VALUES (
    auth.uid(),
    v_actor_email,
    'client_closed',
    'client',
    p_client_id::text,
    jsonb_build_object('status', 'closed', 'closure_notes', NULLIF(trim(COALESCE(p_closure_notes, '')), '')),
    jsonb_build_object('client_ref', v_client.client_ref)
  );

  RETURN jsonb_build_object('closed', true, 'client_id', p_client_id, 'closed_at', now());
END;
$$;

REVOKE ALL ON FUNCTION public.close_client_record(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.close_client_record(uuid, text) TO authenticated;


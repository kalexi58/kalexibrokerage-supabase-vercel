-- Keep referral rewards, displayed balances and redemption requests on one ledger.
CREATE OR REPLACE FUNCTION public.award_agent_referral_token()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NEW.agent_id IS NOT NULL THEN
    INSERT INTO public.agent_token_ledger (
      agent_id, entry_type, token_delta, reference_type, reference_id, description
    )
    VALUES (
      NEW.agent_id, 'earned', 1, 'client', NEW.id,
      'One reward token earned for a client registered through the agent referral.'
    )
    ON CONFLICT (agent_id, entry_type, reference_type, reference_id)
      WHERE reference_id IS NOT NULL
    DO NOTHING;
  END IF;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.award_agent_referral_token() FROM PUBLIC;

-- Restore ledger entries for referred clients already in the system.
INSERT INTO public.agent_token_ledger (
  agent_id, entry_type, token_delta, reference_type, reference_id, description
)
SELECT
  c.agent_id, 'earned', 1, 'client', c.id,
  'Backfilled reward token for an existing referred client.'
FROM public.clients c
WHERE c.agent_id IS NOT NULL
ON CONFLICT (agent_id, entry_type, reference_type, reference_id)
  WHERE reference_id IS NOT NULL
DO NOTHING;

DROP TRIGGER IF EXISTS clients_award_agent_referral_token ON public.clients;
CREATE TRIGGER clients_award_agent_referral_token
AFTER INSERT ON public.clients
FOR EACH ROW
EXECUTE FUNCTION public.award_agent_referral_token();

-- The redemption screen reads these rows with the authenticated client.
ALTER TABLE public.agent_redemptions ENABLE ROW LEVEL SECURITY;
GRANT SELECT ON public.agent_redemptions TO authenticated;

DROP POLICY IF EXISTS agent_redemptions_staff_view ON public.agent_redemptions;
CREATE POLICY agent_redemptions_staff_view
ON public.agent_redemptions
FOR SELECT TO authenticated
USING (public.has_permission(auth.uid(), 'agents.view'));

-- The dashboard and redemption RPC now use the same ledger and reservation rules.
CREATE OR REPLACE FUNCTION public.request_agent_token_redemption(_tokens integer)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor uuid := auth.uid();
  v_agent_id uuid;
  v_agent_count integer;
  v_earned_tokens bigint;
  v_reserved_tokens bigint;
  v_available_tokens bigint;
  v_amount numeric(14, 2);
  v_redemption_id uuid;
BEGIN
  IF NOT public.maintenance_access_allowed() THEN
    RAISE EXCEPTION 'Agent reward processing is unavailable during maintenance.';
  END IF;
  IF v_actor IS NULL THEN
    RAISE EXCEPTION 'Authentication required.';
  END IF;
  IF _tokens IS NULL OR _tokens < 1 THEN
    RAISE EXCEPTION 'Enter a valid number of tokens.';
  END IF;

  SELECT count(*)::integer
  INTO v_agent_count
  FROM public.agents
  WHERE user_id = v_actor
    AND status = 'active'
    AND expires_at > now();

  IF v_agent_count = 0 THEN
    RAISE EXCEPTION 'Only active, verified agents can redeem tokens.';
  ELSIF v_agent_count > 1 THEN
    RAISE EXCEPTION 'Multiple active agent accounts are linked to this user. Contact Kalexi.';
  END IF;

  SELECT id INTO v_agent_id
  FROM public.agents
  WHERE user_id = v_actor
    AND status = 'active'
    AND expires_at > now()
  FOR UPDATE;

  SELECT coalesce(sum(token_delta), 0)::bigint
  INTO v_earned_tokens
  FROM public.agent_token_ledger
  WHERE agent_id = v_agent_id;

  SELECT coalesce(sum(tokens_used), 0)::bigint
  INTO v_reserved_tokens
  FROM public.agent_redemptions
  WHERE agent_id = v_agent_id
    AND status <> 'rejected';

  v_available_tokens := v_earned_tokens - v_reserved_tokens;

  IF v_available_tokens < 0 THEN
    RAISE EXCEPTION 'Your token balance needs company review. Contact Kalexi.';
  END IF;
  IF _tokens > v_available_tokens THEN
    RAISE EXCEPTION 'Insufficient tokens. Available: %, requested: %.',
      v_available_tokens, _tokens;
  END IF;

  v_amount := _tokens * 1000;

  INSERT INTO public.agent_redemptions (
    agent_id, tokens_used, amount, currency, status
  )
  VALUES (v_agent_id, _tokens, v_amount, 'UGX', 'requested')
  RETURNING id INTO v_redemption_id;

  INSERT INTO public.audit_logs (
    actor_id, action, entity_type, entity_id, new_value
  )
  VALUES (
    v_actor, 'agent.tokens_redemption_requested', 'agent_redemptions',
    v_redemption_id::text,
    jsonb_build_object(
      'agent_id', v_agent_id, 'tokens', _tokens,
      'amount', v_amount, 'currency', 'UGX', 'status', 'requested'
    )
  );

  RETURN jsonb_build_object(
    'success', true,
    'redemption_id', v_redemption_id,
    'tokens_requested', _tokens,
    'amount', v_amount,
    'currency', 'UGX',
    'status', 'requested',
    'remaining_tokens', v_available_tokens - _tokens
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.set_agent_redemption_status(
  _redemption_id uuid,
  _next_status text
)
RETURNS public.agent_redemptions
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor uuid := auth.uid();
  v_redemption public.agent_redemptions%ROWTYPE;
  v_updated public.agent_redemptions%ROWTYPE;
BEGIN
  IF NOT public.maintenance_access_allowed() THEN
    RAISE EXCEPTION 'Agent reward processing is unavailable during maintenance.';
  END IF;
  IF v_actor IS NULL OR NOT public.has_permission(v_actor, 'agents.manage') THEN
    RAISE EXCEPTION 'You do not have permission to process agent rewards.';
  END IF;
  IF _next_status IS NULL OR _next_status NOT IN ('approved', 'paid', 'rejected') THEN
    RAISE EXCEPTION 'Unsupported reward status.';
  END IF;

  SELECT * INTO v_redemption
  FROM public.agent_redemptions
  WHERE id = _redemption_id
  FOR UPDATE;

  IF NOT FOUND OR NOT (
    (v_redemption.status IN ('requested', 'pending') AND _next_status IN ('approved', 'rejected'))
    OR (v_redemption.status = 'approved' AND _next_status IN ('paid', 'rejected'))
  ) THEN
    RAISE EXCEPTION 'This request is no longer available for that action. Refresh and try again.';
  END IF;

  PERFORM 1 FROM public.agents WHERE id = v_redemption.agent_id FOR UPDATE;

  UPDATE public.agent_redemptions
  SET status = _next_status, processed_by = v_actor, processed_at = now()
  WHERE id = _redemption_id
    AND status = v_redemption.status
  RETURNING * INTO v_updated;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Request status changed before it could be processed.';
  END IF;

  INSERT INTO public.audit_logs (
    actor_id, action, entity_type, entity_id, previous_value, new_value
  )
  VALUES (
    v_actor, 'agent.redemption_' || _next_status,
    'agent_redemptions', _redemption_id::text,
    jsonb_build_object('status', v_redemption.status),
    jsonb_build_object(
      'status', _next_status, 'amount', v_redemption.amount,
      'currency', v_redemption.currency, 'tokens_used', v_redemption.tokens_used
    )
  );

  RETURN v_updated;
END;
$$;

REVOKE ALL ON FUNCTION public.request_agent_token_redemption(integer) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.set_agent_redemption_status(uuid, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.request_agent_token_redemption(integer) TO authenticated;
GRANT EXECUTE ON FUNCTION public.set_agent_redemption_status(uuid, text) TO authenticated;

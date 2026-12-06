CREATE OR REPLACE FUNCTION public.resolve_deal_offer(p_offer_id uuid, p_decision text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_offer public.offers%ROWTYPE;
  v_deal public.deals%ROWTYPE;
  v_rejected integer := 0;
  v_decision text := lower(trim(coalesce(p_decision,'')));
BEGIN
  IF auth.uid() IS NULL OR NOT public.has_permission(auth.uid(), 'deals.edit') THEN
    RAISE EXCEPTION 'Deal edit permission is required.' USING ERRCODE = '42501';
  END IF;

  IF v_decision NOT IN ('accepted','rejected') THEN
    RAISE EXCEPTION 'Offer decision must be accepted or rejected.' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_offer
  FROM public.offers
  WHERE id = p_offer_id AND archived_at IS NULL
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Offer not found or archived.' USING ERRCODE = 'P0002';
  END IF;

  SELECT * INTO v_deal
  FROM public.deals
  WHERE id = v_offer.deal_id AND archived_at IS NULL
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'The related deal is not available.' USING ERRCODE = 'P0002';
  END IF;

  IF lower(coalesce(v_deal.status,'')) = 'closed' OR lower(coalesce(v_deal.stage,'')) = 'closed' THEN
    RAISE EXCEPTION 'Offers cannot be changed after a deal is closed.' USING ERRCODE = '55000';
  END IF;

  IF v_decision = 'accepted' THEN
    UPDATE public.offers
    SET status = 'rejected', updated_at = now()
    WHERE deal_id = v_offer.deal_id
      AND id <> p_offer_id
      AND archived_at IS NULL
      AND lower(coalesce(status,'')) IN ('pending','submitted');
    GET DIAGNOSTICS v_rejected = ROW_COUNT;
  END IF;

  UPDATE public.offers
  SET status = v_decision, updated_at = now()
  WHERE id = p_offer_id
  RETURNING * INTO v_offer;

  RETURN jsonb_build_object(
    'offer', to_jsonb(v_offer),
    'other_pending_offers_rejected', v_rejected
  );
END;
$function$
;
REVOKE ALL ON FUNCTION public.resolve_deal_offer(uuid,text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.resolve_deal_offer(uuid,text) TO authenticated;

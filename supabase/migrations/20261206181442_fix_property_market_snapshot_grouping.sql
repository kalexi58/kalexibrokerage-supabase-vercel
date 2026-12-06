CREATE OR REPLACE FUNCTION public.collect_property_market_snapshot()
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  r record;
  v_rows integer := 0;
BEGIN
  FOR r IN
    SELECT
      'market.property.count.' || md5(lower(location_norm) || '|' || currency_norm) AS metric_key,
      count(*)::numeric AS metric_value,
      jsonb_build_object('metric_type','property_listing_count','location',location_norm,'currency',currency_norm) AS metadata
    FROM (
      SELECT coalesce(nullif(trim(location),''),'Unspecified') AS location_norm,
             coalesce(currency,'UGX') AS currency_norm
      FROM public.properties
      WHERE archived_at IS NULL
        AND lower(coalesce(status,'')) NOT IN ('sold','closed','withdrawn','archived')
        AND lower(coalesce(verification_status,'')) = 'verified'
    ) property_rows
    GROUP BY location_norm, currency_norm

    UNION ALL

    SELECT
      'market.opportunity.supply.' || md5(lower(location_norm) || '|' || currency_norm) AS metric_key,
      count(*)::numeric AS metric_value,
      jsonb_build_object('metric_type','verified_opportunity_supply_count','location',location_norm,'currency',currency_norm) AS metadata
    FROM (
      SELECT coalesce(nullif(trim(location),''),'Unspecified') AS location_norm,
             coalesce(currency,'UGX') AS currency_norm
      FROM public.opportunities
      WHERE archived_at IS NULL
        AND lower(coalesce(status,'')) NOT IN ('closed','withdrawn','archived','sold')
        AND lower(coalesce(verification_status,'')) = 'verified'
        AND lower(coalesce(opportunity_type,'')) IN ('supply','sale')
    ) opportunity_rows
    GROUP BY location_norm, currency_norm

    UNION ALL

    SELECT
      'market.requirement.demand.' || md5(lower(location_norm) || '|' || currency_norm) AS metric_key,
      count(*)::numeric AS metric_value,
      jsonb_build_object('metric_type','open_buyer_demand_count','location',location_norm,'currency',currency_norm) AS metadata
    FROM (
      SELECT coalesce(nullif(trim(location),''),'Unspecified') AS location_norm,
             coalesce(currency,'UGX') AS currency_norm
      FROM public.client_requirements
      WHERE archived_at IS NULL
        AND lower(coalesce(status,'')) = 'open'
        AND (lower(coalesce(sector,'')) LIKE '%real estate%' OR lower(coalesce(sector,'')) LIKE '%land%')
    ) requirement_rows
    GROUP BY location_norm, currency_norm

    UNION ALL

    SELECT
      'market.property.asking_avg.' || md5(lower(location_norm) || '|' || currency_norm) AS metric_key,
      avg(asking_price)::numeric AS metric_value,
      jsonb_build_object(
        'metric_type','average_verified_asking_price',
        'location',location_norm,
        'currency',currency_norm,
        'priced_listing_count',count(asking_price),
        'minimum_asking_price',min(asking_price),
        'maximum_asking_price',max(asking_price)
      ) AS metadata
    FROM (
      SELECT coalesce(nullif(trim(location),''),'Unspecified') AS location_norm,
             coalesce(currency,'UGX') AS currency_norm,
             asking_price
      FROM public.properties
      WHERE archived_at IS NULL
        AND lower(coalesce(status,'')) NOT IN ('sold','closed','withdrawn','archived')
        AND lower(coalesce(verification_status,'')) = 'verified'
        AND asking_price IS NOT NULL
    ) priced_property_rows
    GROUP BY location_norm, currency_norm
  LOOP
    INSERT INTO public.intelligence_daily_snapshots(snapshot_date, metric_key, metric_value, metadata)
    VALUES (CURRENT_DATE, r.metric_key, r.metric_value, r.metadata)
    ON CONFLICT (snapshot_date, metric_key)
    DO UPDATE SET metric_value = EXCLUDED.metric_value, metadata = EXCLUDED.metadata, created_at = NOW();
    v_rows := v_rows + 1;
  END LOOP;

  RETURN jsonb_build_object('status','completed','snapshot_date',CURRENT_DATE,'market_metrics_written',v_rows);
END;
$function$
;
REVOKE ALL ON FUNCTION public.collect_property_market_snapshot() FROM PUBLIC, anon, authenticated;

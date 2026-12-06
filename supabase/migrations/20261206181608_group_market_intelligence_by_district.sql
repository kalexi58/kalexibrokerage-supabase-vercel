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
      SELECT coalesce(nullif(trim(district),''),nullif(trim(location),''),'Unspecified') AS location_norm,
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
      SELECT coalesce(nullif(trim(district),''),nullif(trim(location),''),'Unspecified') AS location_norm,
             coalesce(currency,'UGX') AS currency_norm
      FROM public.opportunities
      WHERE archived_at IS NULL
        AND lower(coalesce(status,'')) NOT IN ('closed','withdrawn','archived','sold')
        AND lower(coalesce(verification_status,'')) = 'verified'
        AND lower(coalesce(opportunity_type,'')) IN ('supply','sale')
        AND lower(coalesce(title,'')) NOT LIKE '%test%'
        AND lower(coalesce(owner_name,'')) NOT LIKE '%test%'
    ) opportunity_rows
    GROUP BY location_norm, currency_norm

    UNION ALL

    SELECT
      'market.requirement.demand.' || md5(lower(location_norm) || '|' || currency_norm) AS metric_key,
      count(*)::numeric AS metric_value,
      jsonb_build_object('metric_type','open_buyer_demand_count','location',location_norm,'currency',currency_norm) AS metadata
    FROM (
      SELECT coalesce(nullif(trim(district),''),nullif(trim(location),''),'Unspecified') AS location_norm,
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
      SELECT coalesce(nullif(trim(district),''),nullif(trim(location),''),'Unspecified') AS location_norm,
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

CREATE OR REPLACE FUNCTION public.analyze_property_market_intelligence()
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_property_stats jsonb := '[]'::jsonb;
  v_seller_activity jsonb := '[]'::jsonb;
  v_supply_by_area jsonb := '[]'::jsonb;
  v_buyer_demand jsonb := '[]'::jsonb;
  v_area_activity jsonb := '[]'::jsonb;
  v_area_momentum jsonb := '[]'::jsonb;
  v_completed_deals jsonb := '[]'::jsonb;
  v_completed_deal_count integer := 0;
  v_findings jsonb := '[]'::jsonb;
  v_summary jsonb;
  v_report_id uuid;
  v_latest date;
  v_previous date;
  v_property_count integer := 0;
  v_priced_count integer := 0;
  v_requirement_count integer := 0;
  v_supply_count integer := 0;
BEGIN
  SELECT count(*), count(asking_price)
  INTO v_property_count, v_priced_count
  FROM public.properties
  WHERE archived_at IS NULL
    AND lower(coalesce(status,'')) NOT IN ('sold','closed','withdrawn','archived')
    AND lower(coalesce(verification_status,'')) = 'verified';

  SELECT count(*)
  INTO v_supply_count
  FROM public.opportunities
  WHERE archived_at IS NULL
    AND lower(coalesce(status,'')) NOT IN ('closed','withdrawn','archived','sold')
    AND lower(coalesce(verification_status,'')) = 'verified'
    AND lower(coalesce(opportunity_type,'')) IN ('supply','sale')
        AND lower(coalesce(title,'')) NOT LIKE '%test%'
        AND lower(coalesce(owner_name,'')) NOT LIKE '%test%';

  SELECT count(*)
  INTO v_requirement_count
  FROM public.client_requirements
  WHERE archived_at IS NULL
    AND lower(coalesce(status,'')) = 'open'
    AND (lower(coalesce(sector,'')) LIKE '%real estate%' OR lower(coalesce(sector,'')) LIKE '%land%');

  SELECT coalesce(jsonb_agg(to_jsonb(s) ORDER BY s.listing_count DESC), '[]'::jsonb)
  INTO v_property_stats
  FROM (
    SELECT
      coalesce(nullif(trim(p.district),''),nullif(trim(p.location),''),'Unspecified') AS location,
      coalesce(p.currency,'UGX') AS currency,
      count(*)::integer AS listing_count,
      count(p.asking_price)::integer AS priced_listing_count,
      round(avg(p.asking_price),0) AS average_asking_price,
      min(p.asking_price) AS lowest_asking_price,
      max(p.asking_price) AS highest_asking_price,
      count(DISTINCT p.client_id)::integer AS seller_count,
      CASE WHEN count(p.asking_price) >= 5 THEN 'moderate' ELSE 'low' END AS sample_confidence
    FROM public.properties p
    WHERE p.archived_at IS NULL
      AND lower(coalesce(p.status,'')) NOT IN ('sold','closed','withdrawn','archived')
      AND lower(coalesce(p.verification_status,'')) = 'verified'
    GROUP BY coalesce(nullif(trim(p.district),''),nullif(trim(p.location),''),'Unspecified'), coalesce(p.currency,'UGX')
  ) s;

  SELECT coalesce(jsonb_agg(to_jsonb(s) ORDER BY s.listing_count DESC), '[]'::jsonb)
  INTO v_seller_activity
  FROM (
    SELECT
      c.id AS seller_client_id,
      c.full_name AS seller_name,
      count(p.id)::integer AS listing_count,
      count(p.asking_price)::integer AS priced_listing_count,
      array_agg(DISTINCT coalesce(nullif(trim(p.district),''),nullif(trim(p.location),''),'Unspecified')) AS listed_areas
    FROM public.properties p
    JOIN public.clients c ON c.id = p.client_id
    WHERE p.archived_at IS NULL
      AND lower(coalesce(p.status,'')) NOT IN ('sold','closed','withdrawn','archived')
      AND lower(coalesce(p.verification_status,'')) = 'verified'
    GROUP BY c.id, c.full_name
  ) s;

  SELECT coalesce(jsonb_agg(to_jsonb(s) ORDER BY s.opportunity_count DESC), '[]'::jsonb)
  INTO v_supply_by_area
  FROM (
    SELECT
      coalesce(nullif(trim(district),''),nullif(trim(location),''),'Unspecified') AS location,
      coalesce(currency,'UGX') AS currency,
      lower(coalesce(opportunity_type,'supply')) AS supply_type,
      count(*)::integer AS opportunity_count,
      count(price)::integer AS priced_opportunity_count,
      round(avg(price),0) AS average_asking_price,
      min(price) AS lowest_asking_price,
      max(price) AS highest_asking_price,
      array_agg(DISTINCT owner_name) FILTER (WHERE nullif(trim(owner_name),'') IS NOT NULL) AS seller_names
    FROM public.opportunities
    WHERE archived_at IS NULL
      AND lower(coalesce(status,'')) NOT IN ('closed','withdrawn','archived','sold')
      AND lower(coalesce(verification_status,'')) = 'verified'
      AND lower(coalesce(opportunity_type,'')) IN ('supply','sale')
        AND lower(coalesce(title,'')) NOT LIKE '%test%'
        AND lower(coalesce(owner_name,'')) NOT LIKE '%test%'
    GROUP BY coalesce(nullif(trim(district),''),nullif(trim(location),''),'Unspecified'), coalesce(currency,'UGX'), lower(coalesce(opportunity_type,'supply'))
  ) s;

  SELECT coalesce(jsonb_agg(to_jsonb(d) ORDER BY d.open_buyer_requirements DESC), '[]'::jsonb)
  INTO v_buyer_demand
  FROM (
    SELECT
      coalesce(nullif(trim(district),''),nullif(trim(location),''),'Unspecified') AS location,
      coalesce(currency,'UGX') AS currency,
      count(*)::integer AS open_buyer_requirements,
      round(avg(budget_min),0) AS average_minimum_budget,
      round(avg(budget_max),0) AS average_maximum_budget,
      min(budget_min) AS lowest_minimum_budget,
      max(budget_max) AS highest_maximum_budget
    FROM public.client_requirements
    WHERE archived_at IS NULL
      AND lower(coalesce(status,'')) = 'open'
      AND (lower(coalesce(sector,'')) LIKE '%real estate%' OR lower(coalesce(sector,'')) LIKE '%land%')
    GROUP BY coalesce(nullif(trim(district),''),nullif(trim(location),''),'Unspecified'), coalesce(currency,'UGX')
  ) d;

  SELECT coalesce(jsonb_agg(to_jsonb(a) ORDER BY a.activity_score DESC), '[]'::jsonb)
  INTO v_area_activity
  FROM (
    SELECT
      coalesce(nullif(trim(district),''),nullif(trim(location),''),'Unspecified') AS location,
      coalesce(currency,'UGX') AS currency,
      sum(property_listings)::integer AS verified_property_listings,
      sum(verified_opportunities)::integer AS verified_opportunities,
      sum(open_buyer_demand)::integer AS open_buyer_requirements,
      (sum(property_listings) + sum(verified_opportunities) + sum(open_buyer_demand))::integer AS activity_score
    FROM (
      SELECT coalesce(nullif(trim(district),''),nullif(trim(location),''),'Unspecified') AS location, coalesce(currency,'UGX') AS currency,
        count(*) AS property_listings, 0::bigint AS verified_opportunities, 0::bigint AS open_buyer_demand
      FROM public.properties
      WHERE archived_at IS NULL AND lower(coalesce(status,'')) NOT IN ('sold','closed','withdrawn','archived')
        AND lower(coalesce(verification_status,'')) = 'verified'
      GROUP BY coalesce(nullif(trim(district),''),nullif(trim(location),''),'Unspecified'), coalesce(currency,'UGX')
      UNION ALL
      SELECT coalesce(nullif(trim(district),''),nullif(trim(location),''),'Unspecified'), coalesce(currency,'UGX'),
        0::bigint, count(*), 0::bigint
      FROM public.opportunities
      WHERE archived_at IS NULL AND lower(coalesce(status,'')) NOT IN ('closed','withdrawn','archived','sold')
        AND lower(coalesce(verification_status,'')) = 'verified'
        AND lower(coalesce(opportunity_type,'')) IN ('supply','sale')
        AND lower(coalesce(title,'')) NOT LIKE '%test%'
        AND lower(coalesce(owner_name,'')) NOT LIKE '%test%'
      GROUP BY coalesce(nullif(trim(district),''),nullif(trim(location),''),'Unspecified'), coalesce(currency,'UGX')
      UNION ALL
      SELECT coalesce(nullif(trim(district),''),nullif(trim(location),''),'Unspecified'), coalesce(currency,'UGX'),
        0::bigint, 0::bigint, count(*)
      FROM public.client_requirements
      WHERE archived_at IS NULL AND lower(coalesce(status,'')) = 'open'
        AND (lower(coalesce(sector,'')) LIKE '%real estate%' OR lower(coalesce(sector,'')) LIKE '%land%')
      GROUP BY coalesce(nullif(trim(district),''),nullif(trim(location),''),'Unspecified'), coalesce(currency,'UGX')
    ) activity
    GROUP BY location, currency
  ) a;

  SELECT max(snapshot_date) INTO v_latest
  FROM public.intelligence_daily_snapshots
  WHERE metric_key LIKE 'market.%';

  SELECT max(snapshot_date) INTO v_previous
  FROM public.intelligence_daily_snapshots
  WHERE metric_key LIKE 'market.%' AND snapshot_date < v_latest;

  IF v_latest IS NOT NULL AND v_previous IS NOT NULL THEN
    SELECT coalesce(jsonb_agg(to_jsonb(t) ORDER BY t.location), '[]'::jsonb)
    INTO v_area_momentum
    FROM (
      SELECT
        current_row.metadata->>'location' AS location,
        current_row.metadata->>'metric_type' AS metric_type,
        current_row.metric_value AS current_value,
        previous_row.metric_value AS previous_value,
        round(current_row.metric_value - previous_row.metric_value, 2) AS change,
        CASE WHEN previous_row.metric_value = 0 THEN NULL
          ELSE round(((current_row.metric_value - previous_row.metric_value) / abs(previous_row.metric_value)) * 100, 2)
        END AS change_percent,
        CASE WHEN current_row.metric_value > previous_row.metric_value THEN 'increasing'
          WHEN current_row.metric_value < previous_row.metric_value THEN 'decreasing'
          ELSE 'unchanged' END AS observed_direction,
        current_row.metadata->>'currency' AS currency
      FROM public.intelligence_daily_snapshots current_row
      JOIN public.intelligence_daily_snapshots previous_row
        ON previous_row.metric_key = current_row.metric_key
       AND previous_row.snapshot_date = v_previous
      WHERE current_row.snapshot_date = v_latest
        AND current_row.metric_key LIKE 'market.%'
        AND current_row.metadata->>'metric_type' IN ('property_listing_count','verified_opportunity_supply_count','open_buyer_demand_count')
    ) t;
  END IF;

  SELECT count(*)::integer, coalesce(jsonb_agg(to_jsonb(p) ORDER BY p.completed_deal_count DESC), '[]'::jsonb)
  INTO v_completed_deal_count, v_completed_deals
  FROM (
    SELECT
      coalesce(nullif(trim(o.district),''),nullif(trim(o.location),''),'Unspecified') AS location,
      coalesce(d.currency,'UGX') AS currency,
      count(*)::integer AS completed_deal_count,
      round(avg(d.value),0) AS average_completed_deal_value,
      min(d.value) AS lowest_completed_deal_value,
      max(d.value) AS highest_completed_deal_value
    FROM public.deals d
    JOIN public.opportunities o ON o.id = d.opportunity_id
    WHERE d.archived_at IS NULL
      AND lower(coalesce(d.stage,'')) = 'closed'
      AND lower(coalesce(d.status,'')) = 'closed'
      AND lower(coalesce(d.close_outcome,'')) IN ('completed','won','success')
      AND d.value IS NOT NULL AND d.value > 0
    GROUP BY coalesce(nullif(trim(o.district),''),nullif(trim(o.location),''),'Unspecified'), coalesce(d.currency,'UGX')
  ) p;

  v_findings := jsonb_build_array(
    jsonb_build_object(
      'severity', CASE WHEN v_requirement_count > v_property_count + v_supply_count THEN 'medium' ELSE 'info' END,
      'finding', 'Recorded buyer demand versus verified supply',
      'evidence', jsonb_build_object('open_buyer_requirements',v_requirement_count,'verified_property_listings',v_property_count,'verified_opportunities',v_supply_count),
      'interpretation', 'This compares Kalexi records only. It is not a census of the wider property market.'
    ),
    jsonb_build_object(
      'severity', CASE WHEN v_priced_count < 5 THEN 'low_confidence' ELSE 'info' END,
      'finding', 'Asking-price sample size',
      'evidence', jsonb_build_object('priced_verified_properties',v_priced_count),
      'interpretation', CASE WHEN v_priced_count < 5 THEN 'Too few priced verified listings for a reliable area average or price forecast.' ELSE 'Price ranges are calculated from recorded verified asking prices, not completed sale prices.' END
    ),
    jsonb_build_object(
      'severity', CASE WHEN v_completed_deal_count = 0 THEN 'low_confidence' ELSE 'info' END,
      'finding', 'Completed deal value evidence',
      'evidence', jsonb_build_object('completed_deals_with_linked_area',v_completed_deal_count),
      'interpretation', CASE WHEN v_completed_deal_count = 0 THEN 'No completed, closed deals with a linked property area are available for a reliable completed-price analysis.' ELSE 'Completed deal values are separated from advertised asking prices and buyer budgets.' END
    )
  );

  v_summary := jsonb_build_object(
    'analysis_scope','Kalexi internal property, opportunity and buyer-requirement records',
    'verified_property_listings',v_property_count,
    'priced_verified_property_listings',v_priced_count,
    'verified_supply_opportunities',v_supply_count,
    'open_buyer_requirements',v_requirement_count,
    'property_price_statistics_by_area',v_property_stats,
    'completed_deal_value_statistics_by_area',v_completed_deals,
    'completed_deals_with_recorded_value',v_completed_deal_count,
    'seller_activity',v_seller_activity,
    'verified_supply_by_area',v_supply_by_area,
    'buyer_demand_by_area',v_buyer_demand,
    'area_activity',v_area_activity,
    'observed_area_momentum',v_area_momentum,
    'snapshot_comparison_dates',jsonb_build_object('latest',v_latest,'previous',v_previous),
    'data_limitations',jsonb_build_array(
      'Asking prices are not completed transaction prices.',
      'Completed deal values are only included when the deal is closed, has a completed outcome and is linked to a located opportunity.',
      'Location labels reflect the values entered in Kalexi records; district boundaries are not inferred.',
      'Area growth signals require at least two dated snapshots for the same area and metric.',
      'Low sample counts are labelled and must not be treated as market-wide forecasts.'
    )
  );

  INSERT INTO public.intelligence_trend_reports(report_date,report_type,status,summary,findings)
  VALUES (CURRENT_DATE,'property_market_intelligence','completed',v_summary,v_findings)
  RETURNING id INTO v_report_id;

  RETURN jsonb_build_object('status','completed','report_id',v_report_id,'summary',v_summary,'findings',v_findings);
END;
$function$
;
REVOKE ALL ON FUNCTION public.collect_property_market_snapshot() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.analyze_property_market_intelligence() FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.run_intelligence_learning_cycle()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_snapshot jsonb;
  v_operations jsonb;
  v_trends jsonb;
BEGIN
  IF auth.uid() IS NULL
     OR NOT public.has_permission(auth.uid(), 'research.view') THEN
    RAISE EXCEPTION 'Research view permission is required.'
      USING ERRCODE = '42501';
  END IF;

  v_snapshot := public.collect_intelligence_daily_snapshot();

  -- Daily reports are derived summaries. Replace today's summaries on a manual
  -- rerun while preserving the underlying historical snapshots.
  DELETE FROM public.intelligence_trend_reports
  WHERE report_date = CURRENT_DATE
    AND report_type IN ('operational_intelligence', 'daily_trend_analysis');

  v_operations := public.analyze_intelligence_operations();
  v_trends := public.analyze_intelligence_trends();

  RETURN jsonb_build_object(
    'status', 'completed',
    'snapshot', v_snapshot,
    'operations', v_operations,
    'trends', v_trends
  );
END;
$$;

REVOKE ALL ON FUNCTION public.run_intelligence_learning_cycle() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.run_intelligence_learning_cycle() TO authenticated;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM cron.job
    WHERE jobname = 'kalexi-daily-intelligence-trend-analysis'
  ) THEN
    PERFORM cron.schedule(
      'kalexi-daily-intelligence-trend-analysis',
      '20 1 * * *',
      'SELECT public.analyze_intelligence_trends();'
    );
  END IF;
END;
$$;

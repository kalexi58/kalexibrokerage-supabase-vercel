REVOKE ALL ON FUNCTION public.collect_intelligence_daily_snapshot() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.collect_property_market_snapshot() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.analyze_property_market_intelligence() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.run_intelligence_learning_cycle() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.run_intelligence_learning_cycle() TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_intelligence_reports(integer) TO authenticated;

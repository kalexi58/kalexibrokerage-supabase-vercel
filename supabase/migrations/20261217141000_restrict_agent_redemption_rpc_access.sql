BEGIN;
REVOKE EXECUTE ON FUNCTION public.request_agent_token_redemption(integer) FROM anon, authenticated, PUBLIC;
REVOKE EXECUTE ON FUNCTION public.request_agent_token_redemption(integer,text,text,text,text) FROM anon, PUBLIC;
GRANT EXECUTE ON FUNCTION public.request_agent_token_redemption(integer,text,text,text,text) TO authenticated;
REVOKE EXECUTE ON FUNCTION public.set_agent_redemption_status(uuid,text) FROM anon, PUBLIC;
GRANT EXECUTE ON FUNCTION public.set_agent_redemption_status(uuid,text) TO authenticated;
REVOKE EXECUTE ON FUNCTION public.record_agent_redemption_payment(uuid,text,text,text,text,text,text,text,date,uuid) FROM anon, PUBLIC;
GRANT EXECUTE ON FUNCTION public.record_agent_redemption_payment(uuid,text,text,text,text,text,text,text,date,uuid) TO authenticated;
COMMIT;
-- Trigger functions are invoked by PostgreSQL triggers only, never by the Data API.
-- Remove the default PUBLIC execution grants to prevent direct RPC invocation.

REVOKE ALL ON FUNCTION public.create_client_intake_task() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.create_requirement_followup_task() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.create_deal_stage_followup_task() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.create_verification_followup_task() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.notify_assignee_of_client_task() FROM PUBLIC, anon, authenticated;

CREATE TABLE IF NOT EXISTS public.website_webhook_rate_limits (
  ip_hash text PRIMARY KEY,
  window_started_at timestamptz NOT NULL DEFAULT now(),
  request_count integer NOT NULL DEFAULT 0
);
ALTER TABLE public.website_webhook_rate_limits ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.website_webhook_rate_limits FROM anon, authenticated;
GRANT ALL ON public.website_webhook_rate_limits TO service_role;

CREATE OR REPLACE FUNCTION public.consume_website_webhook_rate_limit(
  p_ip_hash text,
  p_window_seconds integer,
  p_max_requests integer
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  current_count integer;
BEGIN
  IF p_window_seconds < 1 OR p_window_seconds > 3600
     OR p_max_requests < 1 OR p_max_requests > 1000
     OR length(p_ip_hash) <> 64 THEN
    RETURN false;
  END IF;
  INSERT INTO public.website_webhook_rate_limits(ip_hash, window_started_at, request_count)
  VALUES (p_ip_hash, now(), 1)
  ON CONFLICT (ip_hash) DO UPDATE
  SET request_count = CASE
        WHEN website_webhook_rate_limits.window_started_at <= now() - make_interval(secs => p_window_seconds) THEN 1
        ELSE website_webhook_rate_limits.request_count + 1
      END,
      window_started_at = CASE
        WHEN website_webhook_rate_limits.window_started_at <= now() - make_interval(secs => p_window_seconds) THEN now()
        ELSE website_webhook_rate_limits.window_started_at
      END
  RETURNING request_count INTO current_count;
  RETURN current_count <= p_max_requests;
END;
$$;
REVOKE ALL ON FUNCTION public.consume_website_webhook_rate_limit(text, integer, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.consume_website_webhook_rate_limit(text, integer, integer) TO service_role;

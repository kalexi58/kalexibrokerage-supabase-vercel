CREATE TABLE IF NOT EXISTS public.property_share_links (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  token text NOT NULL UNIQUE,
  property_id uuid NOT NULL REFERENCES public.properties(id) ON DELETE CASCADE,
  created_by uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL DEFAULT (now() + interval '30 days'),
  revoked_at timestamptz
);
CREATE INDEX IF NOT EXISTS property_share_links_token_active_idx
  ON public.property_share_links(token) WHERE revoked_at IS NULL;
ALTER TABLE public.property_share_links ENABLE ROW LEVEL SECURITY;
COMMENT ON TABLE public.property_share_links IS 'Opaque, revocable, time-limited public view links for verified property marketing. Public access is mediated by api.property-share only.';

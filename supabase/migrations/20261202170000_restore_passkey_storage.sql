CREATE TABLE IF NOT EXISTS public.passkey_credentials (
  credential_id text PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  public_key text NOT NULL,
  counter bigint NOT NULL DEFAULT 0 CHECK (counter >= 0),
  transports text[] NOT NULL DEFAULT '{}',
  device_type text NOT NULL,
  backed_up boolean NOT NULL DEFAULT false,
  friendly_name text NOT NULL CHECK (char_length(friendly_name) BETWEEN 1 AND 60),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS passkey_credentials_user_id_idx
  ON public.passkey_credentials(user_id);

CREATE TABLE IF NOT EXISTS public.passkey_challenges (
  challenge text PRIMARY KEY,
  user_id uuid REFERENCES public.profiles(id) ON DELETE CASCADE,
  challenge_type text NOT NULL CHECK (challenge_type IN ('registration', 'authentication')),
  expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (
    (challenge_type = 'registration' AND user_id IS NOT NULL)
    OR challenge_type = 'authentication'
  )
);

CREATE INDEX IF NOT EXISTS passkey_challenges_expires_at_idx
  ON public.passkey_challenges(expires_at);

ALTER TABLE public.passkey_credentials ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.passkey_challenges ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.passkey_credentials FROM anon, authenticated;
REVOKE ALL ON public.passkey_challenges FROM anon, authenticated;
GRANT ALL ON public.passkey_credentials TO service_role;
GRANT ALL ON public.passkey_challenges TO service_role;

NOTIFY pgrst, 'reload schema';

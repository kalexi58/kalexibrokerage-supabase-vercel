-- Enforce one login email and one normalized phone number per Kalexi account.
-- Uganda local mobile formats (07xxxxxxxx / 7xxxxxxxx) normalize to +2567xxxxxxxx.
-- International numbers retain their country code after punctuation is removed.

CREATE OR REPLACE FUNCTION public.normalize_phone_number(_phone text)
RETURNS text
LANGUAGE sql
IMMUTABLE
PARALLEL SAFE
SET search_path = public
AS $$
  WITH digits AS (
    SELECT regexp_replace(coalesce(_phone, ''), '[^0-9]', '', 'g') AS value
  )
  SELECT CASE
    WHEN value = '' THEN NULL
    WHEN length(value) = 10 AND left(value, 1) = '0' THEN '256' || substr(value, 2)
    ELSE value
  END
  FROM digits;
$$;

CREATE UNIQUE INDEX IF NOT EXISTS profiles_email_lower_unique
  ON public.profiles (lower(btrim(email)));

CREATE UNIQUE INDEX IF NOT EXISTS profiles_phone_normalized_unique
  ON public.profiles (public.normalize_phone_number(phone))
  WHERE public.normalize_phone_number(phone) IS NOT NULL;

CREATE OR REPLACE FUNCTION public.login_email_by_phone(_phone text)
RETURNS TABLE (email text)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT p.email
  FROM public.profiles p
  WHERE p.status = 'active'
    AND public.normalize_phone_number(p.phone) = public.normalize_phone_number(_phone)
    AND public.normalize_phone_number(_phone) IS NOT NULL
  LIMIT 1;
$$;

CREATE OR REPLACE FUNCTION public.profile_phone_available(_phone text, _exclude_user_id uuid DEFAULT NULL)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT public.normalize_phone_number(_phone) IS NOT NULL
    AND NOT EXISTS (
      SELECT 1
      FROM public.profiles p
      WHERE public.normalize_phone_number(p.phone) = public.normalize_phone_number(_phone)
        AND (_exclude_user_id IS NULL OR p.id <> _exclude_user_id)
    );
$$;

REVOKE ALL ON FUNCTION public.login_email_by_phone(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.login_email_by_phone(text) TO service_role;
REVOKE ALL ON FUNCTION public.profile_phone_available(text, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.profile_phone_available(text, uuid) TO service_role;

DROP FUNCTION IF EXISTS public.login_identity(text);

CREATE FUNCTION public.login_identity(_email text)
RETURNS TABLE (
  full_name text,
  job_title text,
  department text,
  photo_url text,
  photo_bucket text
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT
    coalesce(a.full_name, p.full_name)::text,
    coalesce(p.job_title, 'Digital Agent')::text,
    coalesce(p.department, 'Digital Agent Programme')::text,
    coalesce(p.photo_url, a.photo_path)::text,
    CASE
      WHEN p.photo_url IS NOT NULL THEN 'kalexi-avatars'
      WHEN a.photo_path IS NOT NULL THEN 'kalexi-vault'
      ELSE NULL
    END::text
  FROM public.profiles p
  LEFT JOIN public.agents a
    ON a.user_id = p.id
   AND a.status = 'active'
  WHERE lower(p.email) = lower(trim(_email))
    AND p.status = 'active'
  LIMIT 1;
$$;

REVOKE ALL ON FUNCTION public.login_identity(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.login_identity(text) TO anon, authenticated;

CREATE OR REPLACE FUNCTION public.sync_auth_user_email_to_kalexi()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF NEW.email IS DISTINCT FROM OLD.email THEN
    UPDATE public.profiles SET email = NEW.email WHERE id = NEW.id;
    UPDATE public.agents SET email = NEW.email WHERE user_id = NEW.id;
    UPDATE public.agent_applications SET email = NEW.email WHERE user_id = NEW.id;
  END IF;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.sync_auth_user_email_to_kalexi() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS sync_auth_user_email_to_kalexi ON auth.users;
CREATE TRIGGER sync_auth_user_email_to_kalexi
AFTER UPDATE OF email ON auth.users
FOR EACH ROW
EXECUTE FUNCTION public.sync_auth_user_email_to_kalexi();

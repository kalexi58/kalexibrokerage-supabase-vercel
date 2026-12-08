CREATE SEQUENCE IF NOT EXISTS public.website_inquiry_reference_seq START WITH 1 INCREMENT BY 1;

CREATE OR REPLACE FUNCTION public.create_website_inquiry_reference()
RETURNS text
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT 'KB-' ||
    to_char(now() AT TIME ZONE 'Africa/Kampala', 'YYMMDD') || '-' ||
    lpad(nextval('public.website_inquiry_reference_seq')::text, 4, '0');
$$;

REVOKE ALL ON FUNCTION public.create_website_inquiry_reference() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.create_website_inquiry_reference() TO service_role;

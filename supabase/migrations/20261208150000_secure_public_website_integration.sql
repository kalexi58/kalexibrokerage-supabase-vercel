-- Secure Kalexi public website integration.
-- Existing website_enquiries rows are preserved and extended in place.
CREATE TABLE IF NOT EXISTS public.website_enquiries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  reference text UNIQUE,
  event text NOT NULL DEFAULT 'inquiry.created',
  name text NOT NULL,
  email text,
  phone text,
  interest text,
  message text NOT NULL DEFAULT '',
  source_page text,
  form text,
  inquiry_type text,
  service text,
  timezone text,
  website_created_at text,
  source text,
  property_ref text,
  property_id uuid REFERENCES public.properties(id) ON DELETE SET NULL,
  details jsonb NOT NULL DEFAULT '{}'::jsonb,
  status text NOT NULL DEFAULT 'new',
  assigned_to uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  notes text,
  received_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.website_enquiries
  ADD COLUMN IF NOT EXISTS reference text,
  ADD COLUMN IF NOT EXISTS form text,
  ADD COLUMN IF NOT EXISTS inquiry_type text,
  ADD COLUMN IF NOT EXISTS service text,
  ADD COLUMN IF NOT EXISTS timezone text,
  ADD COLUMN IF NOT EXISTS website_created_at text,
  ADD COLUMN IF NOT EXISTS source text,
  ADD COLUMN IF NOT EXISTS property_ref text,
  ADD COLUMN IF NOT EXISTS property_id uuid REFERENCES public.properties(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS details jsonb NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS assigned_to uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS notes text,
  ADD COLUMN IF NOT EXISTS received_at timestamptz NOT NULL DEFAULT now();

CREATE UNIQUE INDEX IF NOT EXISTS website_enquiries_reference_uidx
  ON public.website_enquiries(reference);
CREATE INDEX IF NOT EXISTS website_enquiries_received_at_idx
  ON public.website_enquiries(received_at DESC);
CREATE INDEX IF NOT EXISTS website_enquiries_service_idx
  ON public.website_enquiries(service);
CREATE INDEX IF NOT EXISTS website_enquiries_property_id_idx
  ON public.website_enquiries(property_id);

ALTER TABLE public.website_enquiries
  DROP CONSTRAINT IF EXISTS website_enquiries_status_check;
ALTER TABLE public.website_enquiries
  ADD CONSTRAINT website_enquiries_status_check
  CHECK (status IN ('new','contacted','in_progress','closed','spam')) NOT VALID;
ALTER TABLE public.website_enquiries VALIDATE CONSTRAINT website_enquiries_status_check;

DROP POLICY IF EXISTS "Website enquiry staff update" ON public.website_enquiries;
CREATE POLICY "Website enquiry staff update"
  ON public.website_enquiries FOR UPDATE TO authenticated
  USING (public.has_permission(auth.uid(), 'opportunities.edit'))
  WITH CHECK (public.has_permission(auth.uid(), 'opportunities.edit'));

ALTER TABLE public.properties
  ADD COLUMN IF NOT EXISTS verified_by uuid REFERENCES auth.users(id),
  ADD COLUMN IF NOT EXISTS verified_at timestamptz,
  ADD COLUMN IF NOT EXISTS website_title text,
  ADD COLUMN IF NOT EXISTS website_listing_type text,
  ADD COLUMN IF NOT EXISTS website_property_type text,
  ADD COLUMN IF NOT EXISTS website_area text,
  ADD COLUMN IF NOT EXISTS website_description text,
  ADD COLUMN IF NOT EXISTS website_features text[] NOT NULL DEFAULT '{}',
  ADD COLUMN IF NOT EXISTS website_price_public boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS website_price_note text,
  ADD COLUMN IF NOT EXISTS website_bedrooms integer,
  ADD COLUMN IF NOT EXISTS website_bathrooms integer,
  ADD COLUMN IF NOT EXISTS website_size text,
  ADD COLUMN IF NOT EXISTS website_status text NOT NULL DEFAULT 'not_published',
  ADD COLUMN IF NOT EXISTS website_url text,
  ADD COLUMN IF NOT EXISTS website_synced_at timestamptz,
  ADD COLUMN IF NOT EXISTS website_last_error text;

ALTER TABLE public.properties
  DROP CONSTRAINT IF EXISTS properties_website_listing_type_check;
ALTER TABLE public.properties
  ADD CONSTRAINT properties_website_listing_type_check
  CHECK (website_listing_type IS NULL OR website_listing_type IN ('sale','rent'));
ALTER TABLE public.properties
  DROP CONSTRAINT IF EXISTS properties_website_status_check;
ALTER TABLE public.properties
  ADD CONSTRAINT properties_website_status_check
  CHECK (website_status IN ('not_published','published','failed','unpublished'));

ALTER TABLE public.property_files
  ADD COLUMN IF NOT EXISTS public_approved boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS website_public_path text;

CREATE TABLE IF NOT EXISTS public.website_property_sync_log (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  property_id uuid REFERENCES public.properties(id) ON DELETE SET NULL,
  action text NOT NULL CHECK (action IN ('publish','update','unpublish','bulk_sync','test_connection')),
  http_status integer,
  response jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  user_id uuid REFERENCES auth.users(id) ON DELETE SET NULL
);
CREATE INDEX IF NOT EXISTS website_property_sync_log_property_idx
  ON public.website_property_sync_log(property_id, created_at DESC);
ALTER TABLE public.website_property_sync_log ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Website sync log staff read" ON public.website_property_sync_log;
CREATE POLICY "Website sync log staff read"
  ON public.website_property_sync_log FOR SELECT TO authenticated
  USING (public.has_permission(auth.uid(), 'opportunities.view'));
GRANT SELECT ON public.website_property_sync_log TO authenticated;
GRANT ALL ON public.website_property_sync_log TO service_role;

CREATE TABLE IF NOT EXISTS public.website_sync_state (
  id text PRIMARY KEY,
  cursor bigint NOT NULL DEFAULT 0,
  updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.website_sync_state ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.website_sync_state FROM anon, authenticated;
GRANT ALL ON public.website_sync_state TO service_role;

-- Public image bucket is intentionally separate from private property evidence.
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('kalexi-property-public', 'kalexi-property-public', true, 52428800,
        ARRAY['image/jpeg','image/png','image/webp'])
ON CONFLICT (id) DO UPDATE SET public = true,
  allowed_mime_types = EXCLUDED.allowed_mime_types,
  file_size_limit = EXCLUDED.file_size_limit;

DROP POLICY IF EXISTS "Public website property images read" ON storage.objects;
CREATE POLICY "Public website property images read"
  ON storage.objects FOR SELECT TO public
  USING (bucket_id = 'kalexi-property-public');

-- Only a verification decision recorded through the existing workflow stamps verification.
CREATE OR REPLACE FUNCTION public.stamp_property_verification()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NEW.verification_status = 'verified'
     AND OLD.verification_status IS DISTINCT FROM 'verified' THEN
    NEW.verified_at := now();
    NEW.verified_by := auth.uid();
  ELSIF NEW.verification_status <> 'verified' THEN
    NEW.verified_at := NULL;
    NEW.verified_by := NULL;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS properties_stamp_verification ON public.properties;
CREATE TRIGGER properties_stamp_verification
  BEFORE UPDATE OF verification_status ON public.properties
  FOR EACH ROW EXECUTE FUNCTION public.stamp_property_verification();

-- Keep website status truthful when the property is no longer publishable.
CREATE OR REPLACE FUNCTION public.clear_website_publication_on_property_change()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NEW.verification_status <> 'verified'
     OR NEW.status IN ('sold','leased','rejected')
     OR NEW.archived_at IS NOT NULL THEN
    NEW.website_status := CASE WHEN OLD.website_status = 'published' THEN 'unpublished' ELSE OLD.website_status END;
    NEW.website_url := CASE WHEN OLD.website_status = 'published' THEN NULL ELSE OLD.website_url END;
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS properties_clear_website_publication ON public.properties;
CREATE TRIGGER properties_clear_website_publication
  BEFORE UPDATE OF verification_status, status, archived_at ON public.properties
  FOR EACH ROW EXECUTE FUNCTION public.clear_website_publication_on_property_change();

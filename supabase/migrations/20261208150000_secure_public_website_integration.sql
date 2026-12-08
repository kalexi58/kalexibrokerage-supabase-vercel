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
  ADD COLUMN IF NOT EXISTS event text NOT NULL DEFAULT 'inquiry.created',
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

ALTER TABLE public.website_enquiries ENABLE ROW LEVEL SECURITY;
GRANT SELECT ON public.website_enquiries TO authenticated;
GRANT ALL ON public.website_enquiries TO service_role;
DROP POLICY IF EXISTS "Website enquiry staff view" ON public.website_enquiries;
CREATE POLICY "Website enquiry staff view"
  ON public.website_enquiries FOR SELECT TO authenticated
  USING (public.has_permission(auth.uid(), 'opportunities.view'));

CREATE UNIQUE INDEX IF NOT EXISTS website_enquiries_reference_uidx
  ON public.website_enquiries(reference);
DROP POLICY IF EXISTS "Property files staff public approval" ON public.property_files;
CREATE POLICY "Property files staff public approval"
  ON public.property_files FOR UPDATE TO authenticated
  USING (public.has_permission(auth.uid(), 'properties.edit'))
  WITH CHECK (public.has_permission(auth.uid(), 'properties.edit'));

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
AS $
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
$;
REVOKE ALL ON FUNCTION public.consume_website_webhook_rate_limit(text, integer, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.consume_website_webhook_rate_limit(text, integer, integer) TO service_role;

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

-- Queue website changes transactionally. The scheduled server worker performs remote writes.
CREATE TABLE IF NOT EXISTS public.website_property_sync_queue (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  property_id uuid NOT NULL,
  action text NOT NULL CHECK (action IN ('update','unpublish')),
  attempts integer NOT NULL DEFAULT 0,
  next_attempt_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now(),
  processed_at timestamptz,
  last_error text
);
CREATE INDEX IF NOT EXISTS website_property_sync_queue_pending_idx
  ON public.website_property_sync_queue(next_attempt_at, created_at)
  WHERE processed_at IS NULL;
ALTER TABLE public.website_property_sync_queue ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.website_property_sync_queue FROM anon, authenticated;
GRANT ALL ON public.website_property_sync_queue TO service_role;

CREATE OR REPLACE FUNCTION public.enqueue_website_property_sync()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  should_unpublish boolean := false;
  should_update boolean := false;
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF OLD.website_status = 'published' THEN
      INSERT INTO public.website_property_sync_queue(property_id, action)
      VALUES (OLD.id, 'unpublish');
    END IF;
    RETURN OLD;
  END IF;

  should_unpublish := OLD.website_status = 'published' AND (
    NEW.verification_status <> 'verified'
    OR NEW.status IN ('sold','leased','rejected')
    OR NEW.archived_at IS NOT NULL
  );

  should_update := OLD.website_status = 'published'
    AND NOT should_unpublish
    AND (
      NEW.name IS DISTINCT FROM OLD.name
      OR NEW.category IS DISTINCT FROM OLD.category
      OR NEW.description IS DISTINCT FROM OLD.description
      OR NEW.location IS DISTINCT FROM OLD.location
      OR NEW.asking_price IS DISTINCT FROM OLD.asking_price
      OR NEW.currency IS DISTINCT FROM OLD.currency
      OR NEW.district IS DISTINCT FROM OLD.district
      OR NEW.website_title IS DISTINCT FROM OLD.website_title
      OR NEW.website_listing_type IS DISTINCT FROM OLD.website_listing_type
      OR NEW.website_property_type IS DISTINCT FROM OLD.website_property_type
      OR NEW.website_area IS DISTINCT FROM OLD.website_area
      OR NEW.website_description IS DISTINCT FROM OLD.website_description
      OR NEW.website_features IS DISTINCT FROM OLD.website_features
      OR NEW.website_price_public IS DISTINCT FROM OLD.website_price_public
      OR NEW.website_price_note IS DISTINCT FROM OLD.website_price_note
      OR NEW.website_bedrooms IS DISTINCT FROM OLD.website_bedrooms
      OR NEW.website_bathrooms IS DISTINCT FROM OLD.website_bathrooms
      OR NEW.website_size IS DISTINCT FROM OLD.website_size
    );

  IF should_unpublish THEN
    INSERT INTO public.website_property_sync_queue(property_id, action)
    VALUES (OLD.id, 'unpublish');
  ELSIF should_update THEN
    INSERT INTO public.website_property_sync_queue(property_id, action)
    VALUES (NEW.id, 'update');
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS properties_enqueue_website_sync ON public.properties;
CREATE TRIGGER properties_enqueue_website_sync
  AFTER UPDATE OF verification_status, status, archived_at, name, category, description,
    location, asking_price, currency, district, website_title, website_listing_type,
    website_property_type, website_area, website_description, website_features,
    website_price_public, website_price_note, website_bedrooms, website_bathrooms,
    website_size ON public.properties
  FOR EACH ROW EXECUTE FUNCTION public.enqueue_website_property_sync();

DROP TRIGGER IF EXISTS properties_enqueue_website_delete ON public.properties;
CREATE TRIGGER properties_enqueue_website_delete
  AFTER DELETE ON public.properties
  FOR EACH ROW EXECUTE FUNCTION public.enqueue_website_property_sync();

CREATE OR REPLACE FUNCTION public.enqueue_website_photo_sync()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NEW.public_approved IS DISTINCT FROM OLD.public_approved
     OR NEW.archived_at IS DISTINCT FROM OLD.archived_at THEN
    INSERT INTO public.website_property_sync_queue(property_id, action)
    SELECT p.id, 'update'
    FROM public.properties p
    WHERE p.id = NEW.property_id AND p.website_status = 'published';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS property_files_enqueue_website_photo_sync ON public.property_files;
CREATE TRIGGER property_files_enqueue_website_photo_sync
  AFTER UPDATE OF public_approved, archived_at ON public.property_files
  FOR EACH ROW EXECUTE FUNCTION public.enqueue_website_photo_sync();

CREATE OR REPLACE FUNCTION public.guard_property_update()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  -- Trusted server-side operations use the service role; browser users still
  -- pass the existing properties.verify / properties.edit checks below.
  IF auth.role() = 'service_role' THEN
    RETURN NEW;
  END IF;
  IF NEW.verification_status IS DISTINCT FROM OLD.verification_status THEN
    IF NOT public.has_permission(auth.uid(), 'properties.verify')
       OR OLD.status <> 'pending_verification'
       OR NEW.status NOT IN ('available', 'rejected') THEN
      RAISE EXCEPTION 'Property verification status can only be changed by an authorized reviewer from pending verification.';
    END IF;
  ELSIF NEW.status IS DISTINCT FROM OLD.status THEN
    IF NOT public.has_permission(auth.uid(), 'properties.edit')
       OR NOT (
         (OLD.status = 'available' AND NEW.status = 'under_offer')
         OR (OLD.status = 'under_offer' AND NEW.status IN ('available', 'sold', 'leased'))
       ) THEN
      RAISE EXCEPTION 'Property status transition is not allowed.';
    END IF;
  ELSIF NOT public.has_permission(auth.uid(), 'properties.edit') THEN
    RAISE EXCEPTION 'Property edit permission is required.';
  END IF;
  RETURN NEW;
END;
$$;


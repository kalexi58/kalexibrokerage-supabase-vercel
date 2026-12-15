-- Repair trusted property-media administration and preserve legacy verification evidence.
-- The website-photo approval endpoint validates the caller before using service_role.
-- Allow that trusted server operation to update public-photo metadata without being
-- mistaken for a user archive operation. Authenticated users remain subject to RLS
-- and the existing archive-only guard.

CREATE OR REPLACE FUNCTION public.guard_property_file_archive()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  IF auth.role() = 'service_role' THEN
    RETURN NEW;
  END IF;

  IF OLD.archived_at IS NOT NULL
     OR NEW.archived_at IS NULL
     OR NEW.archived_by IS DISTINCT FROM auth.uid()
     OR ROW(
       NEW.property_id, NEW.category, NEW.display_name, NEW.storage_path,
       NEW.mime_type, NEW.byte_size, NEW.uploaded_by, NEW.created_at
     ) IS DISTINCT FROM ROW(
       OLD.property_id, OLD.category, OLD.display_name, OLD.storage_path,
       OLD.mime_type, OLD.byte_size, OLD.uploaded_by, OLD.created_at
     )
     OR NOT public.has_permission(auth.uid(), 'properties.edit') THEN
    RAISE EXCEPTION 'Property file records can only be archived by authorized property editors.';
  END IF;

  RETURN NEW;
END;
$$;

-- Historical verified rows predate the verification timestamp columns. Backfill
-- only from a recorded verified review, without changing status or the decision.
ALTER TABLE public.properties DISABLE TRIGGER properties_guard_update;

WITH latest_verified_review AS (
  SELECT DISTINCT ON (property_id)
    property_id, reviewed_by, reviewed_at
  FROM public.property_reviews
  WHERE decision = 'verified'
  ORDER BY property_id, reviewed_at DESC
)
UPDATE public.properties AS p
SET verified_at = COALESCE(p.verified_at, r.reviewed_at),
    verified_by = COALESCE(p.verified_by, r.reviewed_by)
FROM latest_verified_review AS r
WHERE p.id = r.property_id
  AND p.verification_status = 'verified'
  AND p.archived_at IS NULL
  AND (p.verified_at IS NULL OR p.verified_by IS NULL);

ALTER TABLE public.properties ENABLE TRIGGER properties_guard_update;

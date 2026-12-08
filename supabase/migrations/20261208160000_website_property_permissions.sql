INSERT INTO public.role_permissions(role_key, permission)
VALUES
  ('management', 'website_properties.manage'),
  ('deals_manager', 'website_properties.manage')
ON CONFLICT (role_key, permission) DO NOTHING;

DROP POLICY IF EXISTS properties_website_metadata_update ON public.properties;
CREATE POLICY properties_website_metadata_update
  ON public.properties FOR UPDATE TO authenticated
  USING (public.has_permission(auth.uid(), 'website_properties.manage'))
  WITH CHECK (public.has_permission(auth.uid(), 'website_properties.manage'));

CREATE OR REPLACE FUNCTION public.guard_property_update()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  IF auth.role() = 'service_role' THEN
    RETURN NEW;
  END IF;

  -- Managers may edit only the explicitly public website listing fields.
  IF public.has_permission(auth.uid(), 'website_properties.manage')
     AND (to_jsonb(NEW) - ARRAY[
       'website_title','website_listing_type','website_property_type','website_area',
       'website_description','website_features','website_price_public','website_price_note',
       'website_bedrooms','website_bathrooms','website_size','updated_at'
     ]) = (to_jsonb(OLD) - ARRAY[
       'website_title','website_listing_type','website_property_type','website_area',
       'website_description','website_features','website_price_public','website_price_note',
       'website_bedrooms','website_bathrooms','website_size','updated_at'
     ]) THEN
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

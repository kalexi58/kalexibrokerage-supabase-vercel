-- Restrict website enquiry access to the intended existing staff roles.
INSERT INTO public.role_permissions(role_key, permission)
VALUES
  ('management', 'website_enquiries.view'),
  ('management', 'website_enquiries.edit'),
  ('deals_manager', 'website_enquiries.view'),
  ('deals_manager', 'website_enquiries.edit')
ON CONFLICT (role_key, permission) DO NOTHING;

DROP POLICY IF EXISTS "Website enquiry staff view" ON public.website_enquiries;
DROP POLICY IF EXISTS "Website enquiry staff update" ON public.website_enquiries;

CREATE POLICY "Website enquiry staff view"
  ON public.website_enquiries FOR SELECT TO authenticated
  USING (public.has_permission(auth.uid(), 'website_enquiries.view'));

CREATE POLICY "Website enquiry staff update"
  ON public.website_enquiries FOR UPDATE TO authenticated
  USING (public.has_permission(auth.uid(), 'website_enquiries.edit'))
  WITH CHECK (public.has_permission(auth.uid(), 'website_enquiries.edit'));

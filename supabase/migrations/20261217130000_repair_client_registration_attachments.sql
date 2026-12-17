-- Repair client registration attachment storage and metadata.
BEGIN;

CREATE TABLE IF NOT EXISTS public.client_registration_attachments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  client_ref text NOT NULL REFERENCES public.clients(client_ref) ON DELETE CASCADE,
  file_name text NOT NULL,
  file_path text NOT NULL UNIQUE,
  file_type text NOT NULL,
  file_category text NOT NULL DEFAULT 'supporting_document',
  uploaded_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_client_registration_attachments_ref
  ON public.client_registration_attachments(client_ref, uploaded_at DESC);

ALTER TABLE public.client_registration_attachments ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.client_registration_attachments FROM anon, authenticated;
GRANT SELECT ON public.client_registration_attachments TO authenticated;

DROP POLICY IF EXISTS client_registration_attachments_staff_read
  ON public.client_registration_attachments;
CREATE POLICY client_registration_attachments_staff_read
  ON public.client_registration_attachments
  FOR SELECT TO authenticated
  USING (public.has_permission(auth.uid(), 'clients.view'));

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'client-registration-attachments',
  'client-registration-attachments',
  false,
  15728640,
  ARRAY[
    'image/jpeg','image/png','image/webp','application/pdf',
    'application/msword',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'application/vnd.ms-excel',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    'video/mp4','video/quicktime'
  ]
)
ON CONFLICT (id) DO UPDATE
SET public = false,
    file_size_limit = 15728640,
    allowed_mime_types = EXCLUDED.allowed_mime_types;

CREATE OR REPLACE FUNCTION public.can_upload_client_registration_attachment(p_path text)
RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, storage, pg_temp
AS $$
DECLARE
  v_parts text[];
BEGIN
  IF p_path IS NULL OR p_path LIKE '%..%' OR p_path LIKE '/%' THEN
    RETURN false;
  END IF;

  v_parts := storage.foldername(p_path);
  IF coalesce(array_length(v_parts, 1), 0) < 2 THEN
    RETURN false;
  END IF;

  RETURN EXISTS (
    SELECT 1
    FROM public.client_registration_invites i
    JOIN public.clients c
      ON c.registered_by = i.created_by
     AND c.client_ref = v_parts[1]
    WHERE i.token = v_parts[2]
      AND i.used_at IS NOT NULL
      AND i.used_at > now() - interval '2 hours'
      AND c.created_at BETWEEN i.used_at - interval '1 minute'
                           AND i.used_at + interval '1 minute'
  );
END;
$$;

REVOKE ALL ON FUNCTION public.can_upload_client_registration_attachment(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.can_upload_client_registration_attachment(text)
  TO anon, authenticated;

CREATE OR REPLACE FUNCTION public.record_client_registration_attachment(
  p_token text,
  p_client_ref text,
  p_file_name text,
  p_file_path text,
  p_file_type text,
  p_file_category text DEFAULT 'supporting_document'
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, storage, pg_temp
AS $$
DECLARE
  v_id uuid;
BEGIN
  IF NULLIF(trim(p_token), '') IS NULL
     OR NULLIF(trim(p_client_ref), '') IS NULL
     OR NULLIF(trim(p_file_name), '') IS NULL
     OR NULLIF(trim(p_file_type), '') IS NULL
     OR p_file_category NOT IN ('profile_photo', 'supporting_document') THEN
    RAISE EXCEPTION 'Invalid registration attachment details.';
  END IF;

  IF split_part(p_file_path, '/', 1) <> p_client_ref
     OR split_part(p_file_path, '/', 2) <> p_token
     OR NOT public.can_upload_client_registration_attachment(p_file_path)
     OR NOT EXISTS (
       SELECT 1 FROM storage.objects
       WHERE bucket_id = 'client-registration-attachments'
         AND name = p_file_path
     ) THEN
    RAISE EXCEPTION 'The registration attachment is not authorised or was not uploaded.';
  END IF;

  INSERT INTO public.client_registration_attachments
    (client_ref, file_name, file_path, file_type, file_category)
  VALUES
    (p_client_ref, left(p_file_name, 255), p_file_path, left(p_file_type, 150), p_file_category)
  RETURNING id INTO v_id;

  RETURN v_id;
END;
$$;

REVOKE ALL ON FUNCTION public.record_client_registration_attachment(text,text,text,text,text,text)
  FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.record_client_registration_attachment(text,text,text,text,text,text)
  TO anon, authenticated;

DROP POLICY IF EXISTS client_registration_attachment_token_upload ON storage.objects;
CREATE POLICY client_registration_attachment_token_upload
  ON storage.objects
  FOR INSERT TO anon, authenticated
  WITH CHECK (
    bucket_id = 'client-registration-attachments'
    AND public.can_upload_client_registration_attachment(name)
  );

DROP POLICY IF EXISTS client_registration_attachment_staff_read ON storage.objects;
CREATE POLICY client_registration_attachment_staff_read
  ON storage.objects
  FOR SELECT TO authenticated
  USING (
    bucket_id = 'client-registration-attachments'
    AND public.has_permission(auth.uid(), 'clients.view')
  );

NOTIFY pgrst, 'reload schema';
COMMIT;

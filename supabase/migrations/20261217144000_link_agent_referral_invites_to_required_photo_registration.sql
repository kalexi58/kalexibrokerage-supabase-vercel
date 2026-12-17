CREATE OR REPLACE FUNCTION public.submit_client_registration(
  p_token text,
  p_full_name text,
  p_phone text,
  p_email text,
  p_company_name text,
  p_client_type text,
  p_sector text,
  p_requirement text,
  p_photo_path text,
  p_photo_name text,
  p_photo_type text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, storage, pg_temp
AS $$
DECLARE
  v_invite public.client_registration_invites%ROWTYPE;
  v_client_id uuid;
  v_client_ref text;
  v_agent_id uuid;
  v_referral_code text;
BEGIN
  IF length(trim(coalesce(p_full_name,''))) < 2
     OR length(trim(coalesce(p_phone,''))) < 6
     OR length(trim(coalesce(p_requirement,''))) < 5 THEN
    RAISE EXCEPTION 'Please complete all required fields';
  END IF;
  IF length(p_full_name) > 120 OR length(p_phone) > 30
     OR length(coalesce(p_email,'')) > 255 OR length(coalesce(p_company_name,'')) > 160
     OR length(p_requirement) > 2000 THEN
    RAISE EXCEPTION 'One or more fields exceed the allowed length';
  END IF;
  IF coalesce(p_email,'') <> '' AND p_email !~* '^[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}$' THEN
    RAISE EXCEPTION 'Enter a valid email address';
  END IF;
  IF p_photo_type NOT IN ('image/jpeg','image/png','image/webp')
     OR nullif(trim(p_photo_name),'') IS NULL
     OR split_part(p_photo_path,'/',1) <> 'pending'
     OR split_part(p_photo_path,'/',2) <> p_token
     OR NOT public.can_upload_client_registration_attachment(p_photo_path)
     OR NOT EXISTS (
       SELECT 1 FROM storage.objects
       WHERE bucket_id='client-registration-attachments' AND name=p_photo_path
     ) THEN
    RAISE EXCEPTION 'A valid profile photograph is required before registration can be submitted.';
  END IF;

  SELECT * INTO v_invite FROM public.client_registration_invites WHERE token=p_token FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Invalid registration invitation'; END IF;
  IF v_invite.used_at IS NOT NULL THEN RAISE EXCEPTION 'This invitation has already been used'; END IF;
  IF v_invite.expires_at < now() THEN RAISE EXCEPTION 'This invitation has expired'; END IF;

  -- Agent referral links create the same one-time registration invite, so the
  -- required-photo and supporting-document workflow is shared with staff invites.
  SELECT a.id,a.referral_code INTO v_agent_id,v_referral_code
  FROM public.agents a
  WHERE a.user_id=v_invite.created_by AND a.status='active' AND a.expires_at>now()
  LIMIT 1;

  IF EXISTS (
    SELECT 1 FROM public.clients
    WHERE regexp_replace(phone,'[^0-9]','','g')=regexp_replace(trim(p_phone),'[^0-9]','','g')
  ) THEN RAISE EXCEPTION 'A client with this phone number already exists. Contact Kalexi for assistance.'; END IF;
  IF nullif(trim(coalesce(p_email,'')),'') IS NOT NULL AND EXISTS (
    SELECT 1 FROM public.clients WHERE lower(email)=lower(trim(p_email))
  ) THEN RAISE EXCEPTION 'A client with this email already exists. Contact Kalexi for assistance.'; END IF;

  INSERT INTO public.clients(
    full_name,phone,email,company_name,client_type,sector,requirement,status,
    registered_by,agent_id,referral_code,photo_path
  ) VALUES (
    trim(p_full_name),trim(p_phone),nullif(trim(coalesce(p_email,'')),''),
    nullif(trim(coalesce(p_company_name,'')),''),trim(p_client_type),trim(p_sector),
    trim(p_requirement),'pending_verification',v_invite.created_by,
    v_agent_id,v_referral_code,p_photo_path
  ) RETURNING id,client_ref INTO v_client_id,v_client_ref;

  INSERT INTO public.client_registration_attachments(
    client_ref,file_name,file_path,file_type,file_category
  ) VALUES (v_client_ref,left(trim(p_photo_name),255),p_photo_path,p_photo_type,'profile_photo');

  UPDATE public.client_registration_invites SET used_at=now() WHERE id=v_invite.id;
  RETURN jsonb_build_object(
    'success',true,'client_id',v_client_id,'client_ref',v_client_ref,
    'agent_id',v_agent_id,'referral_code',v_referral_code
  );
END;
$$;
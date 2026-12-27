alter table public.website_enquiries
  add column if not exists client_id uuid references public.clients(id) on delete set null,
  add column if not exists converted_at timestamptz,
  add column if not exists converted_by uuid references auth.users(id) on delete set null;

create index if not exists website_enquiries_client_id_idx
  on public.website_enquiries(client_id) where client_id is not null;

create or replace function public.convert_website_enquiry_to_client(p_enquiry_id uuid)
returns uuid language plpgsql security definer
set search_path = public set row_security = off
as $$
declare
  v_user_id uuid := auth.uid();
  v_enquiry public.website_enquiries%rowtype;
  v_client_id uuid;
  v_match_count integer;
  v_phone text;
  v_email text;
  v_sector text;
  v_requirement text;
  v_title text;
begin
  if v_user_id is null then raise exception 'Authentication required'; end if;
  if not public.has_permission(v_user_id, 'website_enquiries.edit')
     or not public.has_permission(v_user_id, 'clients.create') then
    raise exception 'You need Website Enquiries edit and Client create permissions to convert this enquiry.';
  end if;

  select * into v_enquiry from public.website_enquiries where id = p_enquiry_id for update;
  if not found then raise exception 'Website enquiry not found.'; end if;
  if v_enquiry.client_id is not null then return v_enquiry.client_id; end if;
  if lower(coalesce(v_enquiry.status,'')) = 'spam' then raise exception 'Spam enquiries cannot be converted into client records.'; end if;

  v_phone := regexp_replace(coalesce(v_enquiry.phone,''), '\D', '', 'g');
  v_email := lower(trim(coalesce(v_enquiry.email,'')));
  if length(trim(coalesce(v_enquiry.name,''))) < 2 then raise exception 'The enquiry needs a valid client name before conversion.'; end if;
  if length(v_phone) < 6 then raise exception 'A valid phone number is required before creating a client record.'; end if;

  select count(*), (array_agg(id))[1] into v_match_count, v_client_id
  from public.clients
  where archived_at is null
    and (
      regexp_replace(coalesce(phone,''), '\D', '', 'g') = v_phone
      or (v_email <> '' and lower(trim(coalesce(email,''))) = v_email)
    );

  if v_match_count > 1 then
    raise exception 'More than one existing client matches this enquiry. Review the Client Register before linking it.';
  elsif v_match_count = 0 then
    v_sector := case
      when lower(coalesce(v_enquiry.service,'')) like '%property%'
        or lower(coalesce(v_enquiry.interest,'')) like '%real estate%'
        or lower(coalesce(v_enquiry.interest,'')) like '%land%' then 'Real Estate & Land'
      when lower(coalesce(v_enquiry.service,'')) like '%agri%'
        or lower(coalesce(v_enquiry.interest,'')) like '%farm%' then 'Agriculture & Produce'
      when lower(coalesce(v_enquiry.service,'')) like '%investment%'
        or lower(coalesce(v_enquiry.interest,'')) like '%investment%' then 'Finance & Investment'
      when lower(coalesce(v_enquiry.service,'')) like '%due diligence%'
        or lower(coalesce(v_enquiry.service,'')) like '%coordination%' then 'Services & Consultancy'
      else 'Other'
    end;

    v_requirement := coalesce(nullif(trim(v_enquiry.message),''), nullif(trim(v_enquiry.interest),''), nullif(trim(v_enquiry.service),''), 'Website enquiry requiring follow-up');
    v_title := left(v_requirement, 160);

    insert into public.clients(full_name, phone, email, company_name, client_type, sector, requirement, registered_by)
    values (
      trim(v_enquiry.name), trim(v_enquiry.phone), nullif(v_email,''),
      nullif(trim(coalesce(v_enquiry.details->>'company_name','')),''),
      'Other', v_sector, v_requirement, v_user_id
    )
    returning id into v_client_id;

    perform public.create_initial_requirement_for_client(v_client_id, v_title, v_requirement);
  end if;

  update public.website_enquiries
  set client_id = v_client_id,
      converted_at = now(),
      converted_by = v_user_id,
      status = case when status = 'new' then 'in_progress' else status end,
      updated_at = now()
  where id = p_enquiry_id;
  return v_client_id;
end;
$$;

revoke all on function public.convert_website_enquiry_to_client(uuid) from public, anon;
grant execute on function public.convert_website_enquiry_to_client(uuid) to authenticated;

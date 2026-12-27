
alter table public.staff_channels
  drop constraint if exists staff_channels_channel_type_check,
  add constraint staff_channels_channel_type_check check (channel_type in ('company','department','direct'));

alter table public.staff_channels add column if not exists direct_key text;
create unique index if not exists staff_channels_direct_key_uidx
  on public.staff_channels(direct_key) where direct_key is not null;

create table if not exists public.staff_channel_members (
  channel_id uuid not null references public.staff_channels(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  added_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  primary key (channel_id, user_id)
);
create index if not exists staff_channel_members_user_idx on public.staff_channel_members(user_id, channel_id);
alter table public.staff_channel_members enable row level security;
revoke all on public.staff_channel_members from anon, authenticated;
grant select on public.staff_channel_members to authenticated;

create or replace function public.can_access_staff_channel(p_channel_id uuid)
returns boolean language sql stable security definer set search_path = public set row_security = off
as $$
  select exists (
    select 1 from public.staff_channels c
    join public.profiles p on p.id = auth.uid()
    where c.id = p_channel_id
      and public.is_active_staff(auth.uid())
      and public.has_permission(auth.uid(), 'messenger.view')
      and (
        c.channel_type = 'company'
        or (c.channel_type = 'department' and (
          public.has_role(auth.uid(), 'super_admin'::public.app_role)
          or lower(trim(coalesce(p.department,''))) = lower(trim(coalesce(c.department,'')))
        ))
        or (c.channel_type = 'direct' and exists (
          select 1 from public.staff_channel_members m
          where m.channel_id = c.id and m.user_id = auth.uid()
        ))
      )
  );
$$;

drop policy if exists staff_channels_read on public.staff_channels;
create policy staff_channels_read on public.staff_channels for select to authenticated
using (public.can_access_staff_channel(id));

drop policy if exists staff_channel_members_read on public.staff_channel_members;
create policy staff_channel_members_read on public.staff_channel_members for select to authenticated
using (user_id = auth.uid() or public.can_access_staff_channel(channel_id));

create or replace function public.create_staff_direct_channel(p_other_user_id uuid)
returns uuid language plpgsql security definer set search_path = public set row_security = off
as $$
declare
  v_user_id uuid := auth.uid();
  v_key text;
  v_channel_id uuid;
begin
  if v_user_id is null or p_other_user_id is null or p_other_user_id = v_user_id then
    raise exception 'Choose another active staff member.';
  end if;
  if not public.is_active_staff(v_user_id) or not public.is_active_staff(p_other_user_id) then
    raise exception 'Direct messaging is available to active staff accounts only.';
  end if;
  if not public.has_permission(v_user_id, 'messenger.view')
     or not public.has_permission(v_user_id, 'messenger.create')
     or not public.has_permission(p_other_user_id, 'messenger.view') then
    raise exception 'One of these accounts does not have staff messenger access.';
  end if;

  v_key := least(v_user_id::text, p_other_user_id::text) || ':' || greatest(v_user_id::text, p_other_user_id::text);
  select id into v_channel_id from public.staff_channels where direct_key = v_key;

  if v_channel_id is null then
    insert into public.staff_channels(name, slug, channel_type, department, description, created_by, direct_key)
    values ('Direct conversation', 'dm-' || replace(v_key, ':', '-'), 'direct', null, 'Private staff conversation', v_user_id, v_key)
    on conflict (direct_key) do update set direct_key = excluded.direct_key
    returning id into v_channel_id;

    insert into public.staff_channel_members(channel_id, user_id, added_by)
    values (v_channel_id, v_user_id, v_user_id), (v_channel_id, p_other_user_id, v_user_id)
    on conflict do nothing;
  end if;
  return v_channel_id;
end;
$$;

revoke all on function public.create_staff_direct_channel(uuid) from public, anon;
grant execute on function public.create_staff_direct_channel(uuid) to authenticated;

update storage.buckets
set allowed_mime_types = array(
  select distinct mime from unnest(coalesce(allowed_mime_types, array[]::text[]) || array[
    'video/mp4','video/webm','video/quicktime','image/gif','image/avif'
  ]) as mime
)
where id = 'kalexi-messenger';

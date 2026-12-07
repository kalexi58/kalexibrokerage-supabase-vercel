create table if not exists public.staff_channels (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  slug text not null unique,
  channel_type text not null default 'company' check (channel_type in ('company','department')),
  department text,
  description text,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check ((channel_type = 'company' and department is null) or (channel_type = 'department' and department is not null))
);
create table if not exists public.staff_messages (
  id uuid primary key default gen_random_uuid(),
  channel_id uuid not null references public.staff_channels(id) on delete cascade,
  sender_id uuid not null references auth.users(id) on delete cascade,
  content text not null default '',
  message_type text not null default 'text' check (message_type in ('text','file','voice')),
  client_id uuid references public.clients(id) on delete set null,
  attachment_path text,
  attachment_name text,
  attachment_mime text,
  attachment_size bigint,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default (now() + interval '7 days'),
  check (length(content) <= 10000),
  check (content <> '' or attachment_path is not null)
);
create index if not exists staff_messages_channel_created_idx on public.staff_messages(channel_id, created_at desc);
create index if not exists staff_messages_expiry_idx on public.staff_messages(expires_at);
create index if not exists staff_messages_client_idx on public.staff_messages(client_id) where client_id is not null;
alter table public.staff_channels enable row level security;
alter table public.staff_messages enable row level security;
insert into public.role_permissions(role_key, permission)
select r.key, p.permission from public.roles r
cross join (values ('messenger.view'), ('messenger.create')) as p(permission)
on conflict (role_key, permission) do nothing;
create or replace function public.can_access_staff_channel(p_channel_id uuid)
returns boolean language sql stable security invoker set search_path = public
as $$
  select exists (
    select 1 from public.staff_channels c
    join public.profiles p on p.id = auth.uid()
    where c.id = p_channel_id
      and public.is_active_staff(auth.uid())
      and public.has_permission(auth.uid(), 'messenger.view')
      and (c.channel_type = 'company' or public.has_role(auth.uid(), 'super_admin'::public.app_role) or lower(trim(coalesce(p.department,''))) = lower(trim(coalesce(c.department,''))))
  );
$$;
drop policy if exists staff_channels_read on public.staff_channels;
create policy staff_channels_read on public.staff_channels for select to authenticated
using (public.is_active_staff(auth.uid()) and public.has_permission(auth.uid(), 'messenger.view')
  and (channel_type = 'company' or public.has_role(auth.uid(), 'super_admin'::public.app_role) or exists (select 1 from public.profiles p where p.id = auth.uid()
    and lower(trim(coalesce(p.department,''))) = lower(trim(coalesce(staff_channels.department,''))))));
drop policy if exists staff_channels_admin_insert on public.staff_channels;
create policy staff_channels_admin_insert on public.staff_channels for insert to authenticated
with check (public.has_role(auth.uid(), 'super_admin'::public.app_role) and created_by = auth.uid());
drop policy if exists staff_messages_read on public.staff_messages;
create policy staff_messages_read on public.staff_messages for select to authenticated
using (public.can_access_staff_channel(channel_id) and expires_at > now());
drop policy if exists staff_messages_insert on public.staff_messages;
create policy staff_messages_insert on public.staff_messages for insert to authenticated
with check (sender_id = auth.uid() and public.has_permission(auth.uid(), 'messenger.create')
  and public.can_access_staff_channel(channel_id) and expires_at <= now() + interval '7 days 1 minute' and expires_at > now());
drop policy if exists staff_messages_delete on public.staff_messages;
create policy staff_messages_delete on public.staff_messages for delete to authenticated
using (sender_id = auth.uid() or public.has_role(auth.uid(), 'super_admin'::public.app_role));
insert into public.staff_channels(name,slug,channel_type,department,description)
values
 ('Company Announcements','announcements','company',null,'Official company-wide announcements.'),
 ('General','general','company',null,'Company-wide internal discussion.'),
 ('Reception','reception','department','Reception','Reception and appointment coordination.'),
 ('Brokerage & Deals','brokerage-deals','department','Brokerage','Brokerage operations and deal coordination.'),
 ('Compliance & Verification','compliance-verification','department','Compliance','Due diligence, verification and compliance coordination.'),
 ('Finance','finance','department','Finance','Finance and payment coordination.'),
 ('Management','management','department','Management','Management coordination and decisions.'),
 ('Operations','operations','department','Operations','Internal operations and administration.')
on conflict (slug) do nothing;
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values ('kalexi-messenger','kalexi-messenger',false,26214400,
 array['image/jpeg','image/png','image/webp','application/pdf','text/plain','application/msword','application/vnd.openxmlformats-officedocument.wordprocessingml.document','application/vnd.ms-excel','application/vnd.openxmlformats-officedocument.spreadsheetml.sheet','audio/webm','audio/ogg','audio/mp4','audio/mpeg'])
on conflict (id) do update set public=false, file_size_limit=26214400;
drop policy if exists staff_messenger_storage_read on storage.objects;
create policy staff_messenger_storage_read on storage.objects for select to authenticated
using (bucket_id='kalexi-messenger' and public.is_active_staff(auth.uid()) and public.can_access_staff_channel(((storage.foldername(name))[1])::uuid));
drop policy if exists staff_messenger_storage_insert on storage.objects;
create policy staff_messenger_storage_insert on storage.objects for insert to authenticated
with check (bucket_id='kalexi-messenger' and public.is_active_staff(auth.uid())
  and (storage.foldername(name))[2]=auth.uid()::text and public.can_access_staff_channel(((storage.foldername(name))[1])::uuid));
drop policy if exists staff_messenger_storage_delete on storage.objects;
create policy staff_messenger_storage_delete on storage.objects for delete to authenticated
using (bucket_id='kalexi-messenger' and ((storage.foldername(name))[2]=auth.uid()::text or public.has_role(auth.uid(),'super_admin'::public.app_role)));
do $$
begin
 if not exists (select 1 from pg_publication_tables where pubname='supabase_realtime' and schemaname='public' and tablename='staff_messages') then
   alter publication supabase_realtime add table public.staff_messages;
 end if;
end $$;
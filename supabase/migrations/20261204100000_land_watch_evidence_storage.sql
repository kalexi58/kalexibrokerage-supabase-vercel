insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('land-watch-evidence','land-watch-evidence',false,15728640,array['image/jpeg','image/png','image/webp','application/pdf'])
on conflict (id) do update set public=false, file_size_limit=15728640, allowed_mime_types=excluded.allowed_mime_types;

drop policy if exists land_watch_evidence_read on storage.objects;
create policy land_watch_evidence_read on storage.objects for select to authenticated
using (bucket_id = 'land-watch-evidence' and public.has_permission(auth.uid(),'land_watch.view'));

drop policy if exists land_watch_evidence_insert on storage.objects;
create policy land_watch_evidence_insert on storage.objects for insert to authenticated
with check (bucket_id = 'land-watch-evidence' and public.has_permission(auth.uid(),'land_watch.create'));

drop policy if exists land_watch_evidence_update on storage.objects;
create policy land_watch_evidence_update on storage.objects for update to authenticated
using (bucket_id = 'land-watch-evidence' and public.has_permission(auth.uid(),'land_watch.edit'))
with check (bucket_id = 'land-watch-evidence' and public.has_permission(auth.uid(),'land_watch.edit'));

drop policy if exists land_watch_evidence_delete on storage.objects;
create policy land_watch_evidence_delete on storage.objects for delete to authenticated
using (bucket_id = 'land-watch-evidence' and public.has_permission(auth.uid(),'land_watch.edit'));

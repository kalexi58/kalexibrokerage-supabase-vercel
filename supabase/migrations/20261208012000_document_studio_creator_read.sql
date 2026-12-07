drop policy if exists documents_creator_read on public.documents;
create policy documents_creator_read on public.documents
for select to authenticated
using (created_by = auth.uid() and public.has_permission(auth.uid(), 'documents.create'));

drop policy if exists "Vault read for document creators" on storage.objects;
create policy "Vault read for document creators" on storage.objects
for select to authenticated
using (
  bucket_id = 'kalexi-vault'
  and (storage.foldername(name))[1] = auth.uid()::text
  and public.has_permission(auth.uid(), 'documents.create')
);
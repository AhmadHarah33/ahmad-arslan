-- =============================================================================
-- Documents get a real editor: formatted text, images, links, tables.
--
-- * content: the editor's document (JSON). body stays as its plain text, for
--   search and the list preview.
-- * Images live in the private bucket document-images under <document id>/…,
--   shown with short-lived links. The writer adds and removes them; whoever
--   can read the document (writer, or everyone when shared) can see them.
-- =============================================================================

alter table public.documents
  add column if not exists content jsonb not null default '{}'::jsonb;

alter table public.documents drop constraint if exists documents_content_ok;
alter table public.documents add constraint documents_content_ok
  check (jsonb_typeof(content) = 'object' and length(content::text) <= 2000000);

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('document-images', 'document-images', false, 5242880, array['image/webp', 'image/jpeg', 'image/png'])
on conflict (id) do nothing;

drop policy if exists "document images read" on storage.objects;
create policy "document images read" on storage.objects
  for select to authenticated using (
    bucket_id = 'document-images'
    and exists (
      select 1 from public.documents d
       where d.id::text = (storage.foldername(name))[1]
         and (d.created_by = auth.uid() or d.shared)
    )
  );

drop policy if exists "document images add" on storage.objects;
create policy "document images add" on storage.objects
  for insert to authenticated with check (
    bucket_id = 'document-images'
    and exists (
      select 1 from public.documents d
       where d.id::text = (storage.foldername(name))[1] and d.created_by = auth.uid()
    )
  );

drop policy if exists "document images remove" on storage.objects;
create policy "document images remove" on storage.objects
  for delete to authenticated using (
    bucket_id = 'document-images'
    and exists (
      select 1 from public.documents d
       where d.id::text = (storage.foldername(name))[1] and d.created_by = auth.uid()
    )
  );

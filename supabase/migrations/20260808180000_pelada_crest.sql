alter table public.peladas add column if not exists crest_url text;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('pelada-crests', 'pelada-crests', true, 5242880, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do nothing;

create policy "pelada crests are public" on storage.objects for select using (bucket_id = 'pelada-crests');
create policy "organizers manage pelada crests" on storage.objects for all
using (bucket_id = 'pelada-crests' and is_pelada_organizer((storage.foldername(name))[1]::uuid))
with check (bucket_id = 'pelada-crests' and is_pelada_organizer((storage.foldername(name))[1]::uuid));

alter table public.profiles add column if not exists carta_brasao_pelada_id uuid references public.peladas(id) on delete set null;

-- Fase 3: mural de avisos. Diretoria posts, every member reads — an
-- announcements board, not a chat (no per-member replies/reactions).
create table if not exists pelada_posts (
  id uuid primary key default gen_random_uuid(),
  pelada_id uuid not null references peladas(id) on delete cascade,
  author_member_id uuid not null references members(id) on delete cascade,
  texto text not null,
  created_at timestamptz not null default now()
);

alter table pelada_posts enable row level security;

create policy "read pelada posts" on pelada_posts for select
  using (is_pelada_organizer(pelada_id) or is_pelada_member(pelada_id));

create policy "organizers write pelada posts" on pelada_posts for all
  using (is_pelada_organizer(pelada_id)) with check (is_pelada_organizer(pelada_id));

revoke all on pelada_posts from anon;

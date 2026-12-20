-- Diretoria has the same operational management rights as the owner: it can
-- invite members and manage the diretoria roster. The owner remains protected
-- because it is stored on peladas.owner_id, never as a removable organizer row.
drop policy if exists "owner adds directoria" on pelada_organizers;
drop policy if exists "owner removes directoria" on pelada_organizers;

create policy "organizers add directoria" on pelada_organizers
  for insert with check (is_pelada_organizer(pelada_id));
create policy "organizers remove directoria" on pelada_organizers
  for delete using (is_pelada_organizer(pelada_id));

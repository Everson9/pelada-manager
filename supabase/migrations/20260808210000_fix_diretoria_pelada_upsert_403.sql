-- Bug: pushState upserts `peladas` on every state change (INSERT ... ON
-- CONFLICT DO UPDATE under the hood). Postgres/PostgREST evaluates the
-- INSERT policy's WITH CHECK for that statement shape even when the actual
-- outcome is an UPDATE on an existing row. The INSERT policy only allowed
-- owner_id = auth.uid(), so a diretoria (co-owner, not the dono) 403'd on
-- every single save — not just check-in reorder, ANY dispatch that reaches
-- the debounced pushState. is_pelada_organizer(id) evaluates false for a
-- genuinely new pelada (no existing row, no pelada_organizers entry yet), so
-- this doesn't loosen who can create a brand-new pelada — only who can
-- upsert an existing one they already co-own.
drop policy if exists "insert own pelada" on peladas;
create policy "insert own pelada" on peladas for insert
  with check (owner_id = auth.uid() or is_pelada_organizer(id));

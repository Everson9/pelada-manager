-- Bug: only dono/diretoria could SELECT a pelada's subscription row, so
-- isPeladaPro() always read false for a regular member — even in a
-- genuinely Pro pelada, Ranking/Mural (and anything else gated on
-- isPeladaPro) stayed invisible to everyone except the organizer(s). Any
-- member just needs to READ the status (not write it) to unlock Pro-gated
-- screens — widen the SELECT policy to the whole pelada, not just its
-- organizers. Every other subscriptions policy (insert/update/delete,
-- 'member' scope) is untouched.
-- OR both checks, not just is_pelada_member — an owner isn't guaranteed to
-- also have a `members` row for themselves, and is_pelada_organizer already
-- covers dono + diretoria correctly; this only ADDS coverage for regular
-- members, never removes the existing organizer access.
drop policy if exists "organizer reads pelada subscription" on subscriptions;
create policy "pelada members read pelada subscription" on subscriptions for select
  using (scope = 'pelada' and (is_pelada_member(scope_id) or is_pelada_organizer(scope_id)));

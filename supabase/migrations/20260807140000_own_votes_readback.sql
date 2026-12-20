-- pelada_votes/pelada_vetos have ZERO select policy by design (anonymity
-- boundary — nobody, not even the organizer, can browse "who voted for
-- whom"). But that also blocked voters from reading back their OWN votes,
-- so "Dar notas"/"Vetar" always rendered blank on reopen, even though the
-- vote was saved — client state (ratedStars/vetoedId) is in-memory only,
-- never rehydrated. Letting a voter see their own rows doesn't leak
-- anything to anyone else: they already know what they picked.

create policy pelada_votes_select_own on pelada_votes for select
  using (
    exists (select 1 from members m where m.id = voter_member_id and m.user_id = auth.uid())
  );

create policy pelada_vetos_select_own on pelada_vetos for select
  using (
    exists (select 1 from members m where m.id = voter_member_id and m.user_id = auth.uid())
  );

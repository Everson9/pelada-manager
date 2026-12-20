-- "Fora da rotação": injury/rest flag on event_participants, independent of
-- status/presente/desistiu. Excludes a player from future sorteios only —
-- gamesPlayed, payment, and presence are untouched.
alter table event_participants
  add column if not exists fora_da_rotacao boolean not null default false;

-- Pre-organized "times fixos" (N teams set up ahead of match day, not just
-- A/B): tags which whole group a still-unassigned participant was manually
-- placed into. Nullable, no default behavior change for anyone not using it
-- — the live sorteio/queue/RECORD_RESULT logic never reads this column.
alter table event_participants add column if not exists group_label smallint;

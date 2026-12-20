-- The live clock and its event log must survive a Realtime refresh or a second
-- device opening the matchday screen.
alter table events add column if not exists match_state jsonb;
alter table events add column if not exists match_history jsonb not null default '[]'::jsonb;

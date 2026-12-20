-- Captures check-in time (presente flipping true) so sorteio can tiebreak
-- by "quem chegou primeiro" among players with the same gamesPlayed, instead
-- of pure random.
alter table event_participants add column if not exists chegou_em timestamptz;

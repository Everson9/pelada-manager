-- Event start time (freeform "HH:MM", optional), used to fetch weather for
-- the exact match hour instead of just the day.
alter table events add column if not exists hora text;

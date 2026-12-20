-- Mensalista/diarista P1: mode toggle + persistent pool-size defaults, pelada-
-- level (same treatment as the default_* round-config columns). Tier per member
-- and the confirm-flow split (P2/P3) come in a later migration.
alter table peladas add column if not exists mensalista_mode boolean not null default false;
alter table peladas add column if not exists mensalista_limit int;
alter table peladas add column if not exists diarista_limit int;

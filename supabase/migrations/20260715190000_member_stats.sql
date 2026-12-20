-- Cumulative career stats live on the member (survive "Finalizar Pelada").
-- Previously local-only; add columns so they sync to Supabase like everything else.
alter table members add column if not exists gols integer not null default 0;
alter table members add column if not exists assistencias integer not null default 0;
alter table members add column if not exists faltas integer not null default 0;

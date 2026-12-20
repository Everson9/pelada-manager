-- Modo goleiro: independent pelada-level toggle (not tied to mensalista_mode).
-- goleiro_limit caps how many goleiro-tagged members are treated as goalkeeper
-- candidates per sorteio — the rest fall back into the regular linha pool.
alter table peladas add column if not exists goleiro_mode boolean not null default false;
alter table peladas add column if not exists goleiro_limit int;

-- 'goleiro' joins the existing five posicao options.
alter table profiles drop constraint if exists profiles_posicao_check;
alter table profiles add constraint profiles_posicao_check
  check (posicao is null or posicao in ('lateral','atacante','zagueiro','gandula','meia','goleiro'));

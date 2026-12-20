-- User can now pick up to 2 posições (was single-select), plus an "Outro"
-- option with free text for whichever slot picks it.
alter table profiles drop constraint if exists profiles_posicao_check;
alter table profiles add constraint profiles_posicao_check
  check (posicao is null or posicao in ('lateral','atacante','zagueiro','gandula','meia','goleiro','outro'));

alter table profiles add column if not exists posicao2 text;
alter table profiles add constraint profiles_posicao2_check
  check (posicao2 is null or posicao2 in ('lateral','atacante','zagueiro','gandula','meia','goleiro','outro'));

alter table profiles add column if not exists posicao_outro_label text;

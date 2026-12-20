-- M2.2 — player profile fields. Editable by the owner of the profile (existing
-- "user updates own profile" policy). apelido is the display name shown to
-- others; nascimento powers the aniversariantes view; posicao is the preferred
-- playing position (five options for now).

alter table profiles add column if not exists full_name text;
alter table profiles add column if not exists apelido text;
alter table profiles add column if not exists foto_url text;
alter table profiles add column if not exists nascimento date;
alter table profiles add column if not exists posicao text
  check (posicao is null or posicao in ('lateral','atacante','zagueiro','gandula','meia'));

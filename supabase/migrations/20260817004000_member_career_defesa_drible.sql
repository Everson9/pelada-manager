-- Completa a migration anterior (20260817003000): `members.gols/assistencias/
-- .../defesas_dificeis` é a carreira acumulada do jogador (sobrevive a
-- "Finalizar Pelada", ao contrário de `event_participants.*_dia` que zera a
-- cada rodada) — os dois campos novos precisam entrar aqui também, achado só
-- na revisão de código porque `members` está numa migration diferente de
-- `event_participants`/`pelada_history_participants`.
alter table members add column if not exists defesas integer not null default 0;
alter table members add column if not exists dribles integer not null default 0;

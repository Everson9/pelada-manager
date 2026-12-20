-- More sorteio config, same client-only-logic pattern as
-- sorteio_mensalista_prioridade (no RPC involved, all read/applied in
-- src/state/AppStateContext.tsx's priorityOrder/balanceOrder/drawTeams).
--
-- default_team_size: pre-fills matchday.tsx's team-size field so the
-- organizer doesn't retype it every single round; still overridable per
-- round like today.
--
-- sorteio_ordem_chegada_enabled (default true): when off, ties in
-- games-played are broken by a fresh random shuffle each draw instead of
-- check-in order.
--
-- sorteio_classificacao_enabled (default true): when off, the draw skips
-- rebalancing the two sides by skill rating entirely — teams are just the
-- priority queue chunked in order, no attempt to keep sides even.
alter table peladas add column if not exists default_team_size integer;
alter table peladas add column if not exists sorteio_ordem_chegada_enabled boolean not null default true;
alter table peladas add column if not exists sorteio_classificacao_enabled boolean not null default true;

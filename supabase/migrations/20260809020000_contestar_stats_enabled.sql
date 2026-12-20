-- Toggle for "Contestar meus dados" (Fase 4), same on/off pattern as the
-- other mercado config knobs. Default true.
alter table peladas
  add column if not exists contestar_stats_enabled boolean not null default true;

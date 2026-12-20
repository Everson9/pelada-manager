-- PTE-04 — a fila de próximos times, montada à mão pela diretoria, passa a
-- viver na rodada.
--
-- Antes desta coluna a edição da previsão morava em estado local do React
-- (`previewOverrideIds`). Isso bastava enquanto o ajuste era feito no
-- intervalo e consumido segundos depois. A partir de agora o organizador monta
-- a fila COM A PARTIDA RolANDO, e o arranjo precisa sobreviver a trocar de
-- aba, recarregar o app e ao próximo `pullRemote` — senão o trabalho some
-- justamente no minuto em que ele deveria estar pronto.
--
-- Formato: array de times, na ordem em que entram; cada time é um array de
-- `member_id`. Ex.: [["uuid-a","uuid-b"],["uuid-c","uuid-d"]].
--
-- Aditiva: null significa "sem edição", e toda rodada existente nasce assim —
-- o comportamento de quem nunca tocar na fila não muda.
alter table events add column if not exists proximos_times jsonb;

comment on column events.proximos_times is
  'PTE-04: fila de próximos times editada à mão. Array de arrays de member_id, na ordem de entrada. null = usar a sugestão do sorteio.';

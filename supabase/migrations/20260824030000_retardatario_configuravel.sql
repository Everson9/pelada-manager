-- Regra do retardatário: ligar/desligar e escolher os minutos (A8, UAT 22/08).
--
-- Hoje a regra existe com valor fixo em código (`LATE_ARRIVAL_GRACE_SECONDS =
-- 5 * 60`, `src/state/reducer.ts`) e é SEMPRE aplicada: quem faz check-in com a
-- partida em curso há mais de 5 min — ou no intervalo depois da primeira
-- partida — vai pro fim da fila em vez de manter a prioridade de "nunca
-- entrou". Pedido do dono: virar ajuste da aba Sorteio.
--
-- **Os defaults preservam exatamente o comportamento de hoje**: ligada, 5
-- minutos. Nenhuma pelada existente muda de comportamento por esta migration.
alter table peladas
  add column if not exists sorteio_retardatario_enabled boolean not null default true;

alter table peladas
  add column if not exists sorteio_retardatario_minutos integer not null default 5
  check (sorteio_retardatario_minutos >= 0);

comment on column peladas.sorteio_retardatario_enabled is
  'Quando false, quem chega tarde mantém a prioridade de quem nunca entrou — a fila ignora o relógio da rodada.';
comment on column peladas.sorteio_retardatario_minutos is
  'Minutos de partida em curso que ainda dão prioridade ao retardatário. Zero = perde a prioridade assim que a bola rola.';

-- **Fora do congelamento de colunas pagas** de
-- `20260821140000_ajustes_tribunal_sao_pro.sql`, pelo mesmo motivo que
-- `default_capacidade_goleiros` ficou de fora: a regra do retardatário JÁ é
-- aplicada à pelada free hoje, sem ela ter pedido. Congelar o ajuste seria
-- manter a regra ligada e tirar o botão de desligar — cobrar pelo remédio de um
-- comportamento imposto, não vender um recurso a mais. Sorteio e fila são o
-- núcleo gratuito do app.

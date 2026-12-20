-- `diarista_pagamentos.member_id` tinha duas regras que se contradiziam.
--
-- `20260723110000` criou a coluna como `not null`.
-- `20260809140000` trocou a chave estrangeira pra `on delete set null`, com a
-- intenção declarada de que "um pagamento já recebido não deve sumir do
-- extrato quando o convidado que o gerou for apagado".
--
-- As duas juntas não funcionam: apagar o convidado faz o Postgres tentar
-- gravar NULL na coluna, a restrição `not null` recusa, e a transação INTEIRA
-- é abortada. Como `trg_delete_paid_guest` apaga o convidado no mesmo
-- instante em que a diária é marcada como paga — e no mesmo transação —, o
-- efeito prático é que **dar baixa na diária de um convidado falha**.
--
-- A correção é completar a intenção de 20260809140000: pra referência poder
-- virar nula, a coluna precisa aceitar nulo. O pagamento continua no extrato
-- (tem `pelada_id`, `event_id` e `valor` próprios, que é o que o caixa soma);
-- o que se perde é só o vínculo com uma pessoa que não existe mais — que é
-- exatamente o desejado.
--
-- Decisão do dono (2026-08-21), que esta migration atende: dado de PARTIDA
-- tem que sobreviver pra não furar o histórico do grupo; dado do JOGADOR
-- convidado pode ser perdido; e o financeiro não pode se perder, porque é o
-- que dá controle de quem devia.
do $$
declare
  v_era_not_null boolean;
begin
  select attnotnull into v_era_not_null
  from pg_attribute
  where attrelid = 'public.diarista_pagamentos'::regclass
    and attname = 'member_id'
    and not attisdropped;

  if v_era_not_null then
    raise notice 'CONFIRMADO: member_id era not null com on delete set null — dar baixa em convidado estava falhando. Corrigindo.';
    alter table diarista_pagamentos alter column member_id drop not null;
  else
    raise notice 'member_id ja aceitava nulo — nada a corrigir.';
  end if;
end $$;

-- Conferência: a regra de exclusão precisa mesmo ser `set null` (código 'n').
-- Se alguém tiver revertido pra cascade em algum momento, o pagamento voltaria
-- a ser apagado junto com o convidado e o caixa perderia dinheiro recebido —
-- falhar aqui é melhor que descobrir isso pelo extrato.
do $$
declare
  v_regra char;
begin
  select c.confdeltype into v_regra
  from pg_constraint c
  where c.conrelid = 'public.diarista_pagamentos'::regclass
    and c.contype = 'f'
    and c.conname = 'diarista_pagamentos_member_id_fkey';

  if v_regra is null then
    raise exception 'FK diarista_pagamentos_member_id_fkey nao encontrada.';
  end if;
  if v_regra <> 'n' then
    raise exception 'FK de member_id esta com regra "%" em vez de SET NULL — pagamento de convidado seria apagado junto com ele.', v_regra;
  end if;
  raise notice 'OK: pagamento de convidado sobrevive a exclusao dele.';
end $$;

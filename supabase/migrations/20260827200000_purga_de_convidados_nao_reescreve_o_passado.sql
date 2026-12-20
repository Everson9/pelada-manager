-- A purga de convidados não reescreve rodada já fechada, e deixa de ser muda.
--
-- Achado em 2026-08-27, auditando os crons depois que o de monitoramento
-- apareceu mentindo "succeeded" havia dias.
--
-- `purge_stale_unpaid_guests()` roda todo dia às 6h e apaga `members` com
-- `is_guest`, mais de 30 dias de idade e nenhum `diarista_pagamentos` pago.
--
-- **Ela nunca apagou ninguém.** Medido: 19 convidados na base, ZERO com mais de
-- 30 dias — a plataforma é nova demais. É uma mina que ainda não pisaram, e é
-- por isso que dá pra desarmar sem regressão nenhuma.
--
-- Dois problemas, e o segundo é o grave.
--
-- **1. Ela é muda.** A função devolve quantos apagou; o cron descarta o retorno.
-- Se numa manhã ela levar dezenove pessoas embora, não existe registro de que
-- isso aconteceu. É a mesma família de tudo que apareceu hoje: automação
-- destrutiva cujo resultado ninguém vê.
--
-- **2. Ela reescreve o passado.** `pelada_history_participants` NÃO guarda nota:
-- a nota das rodadas arquivadas é calculada a partir de `pelada_votes` na hora
-- da leitura. E `pelada_votes.member_id`/`voter_member_id` são `on delete
-- cascade`. Apagar um convidado apaga os votos que ele deu E os que recebeu —
-- então a média e o MVP de uma rodada **já finalizada** mudam sozinhos, semanas
-- depois, porque um cron de faxina passou. Os 19 convidados de hoje entraram em
-- rodada; nenhum é nome digitado por engano.
--
-- Isso contradiz o que o Tribunal promete. Resultado de rodada fechada é fato
-- sobre o passado, não algo que uma limpeza de cadastro possa alterar.
--
-- **O que muda aqui:** a purga passa a pular quem deixou rastro que importa —
-- voto dado, voto recebido ou histórico arquivado. Quem sobra pra ela é
-- exatamente o alvo original: nome que alguém digitou uma vez e nunca virou
-- nada. E ela grava o que fez.
--
-- **O que NÃO muda, e é decisão do dono:** se ele quiser mesmo sumir com esses
-- convidados um dia, o caminho honesto é congelar a nota em
-- `pelada_history_participants` antes — aí apagar o membro deixa de mexer no
-- passado. Isso é spec, não ajuste.
create or replace function purge_stale_unpaid_guests()
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_purged integer;
  v_nomes text;
begin
  with candidates as (
    select m.id, m.name, m.pelada_id
      from members m
     where m.is_guest = true
       and m.created_at < now() - interval '30 days'
       and not exists (
         select 1 from diarista_pagamentos dp
          where dp.member_id = m.id and dp.pago_em is not null
       )
       -- Rastro que importa: apagar isto mexeria em rodada já fechada.
       and not exists (
         select 1 from pelada_votes v
          where v.member_id = m.id or v.voter_member_id = m.id
       )
       and not exists (
         select 1 from pelada_history_participants hp where hp.member_id = m.id
       )
  ),
  apagados as (
    delete from members where id in (select id from candidates)
    returning name
  )
  select count(*), string_agg(name, ', ') into v_purged, v_nomes from apagados;

  -- Sumiço tem que aparecer. Uma linha por execução que de fato apagou algo;
  -- execução vazia (o caso normal) não vira ruído.
  if coalesce(v_purged, 0) > 0 then
    begin
      insert into app_errors (source, message, platform, context)
      values (
        'purga_de_convidados',
        'Purga diária apagou ' || v_purged || ' convidado(s) sem pagamento e sem rastro.',
        'database',
        jsonb_build_object('quantos', v_purged, 'nomes', v_nomes)
      );
    exception when others then
      raise warning 'purga de convidados: nao consegui registrar em app_errors: %', sqlerrm;
    end;
  end if;

  return coalesce(v_purged, 0);
end;
$$;

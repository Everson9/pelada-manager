-- VERIFICAÇÃO — não altera nada. Só lê e reporta.
--
-- Existe porque o dono perguntou, com razão, se as peladas e contas que ele
-- liberou manualmente continuariam Pro depois de a Stripe sair
-- (20260821050000). A conversão deixou `current_period_end` NULO nessas
-- linhas, e nulo é justamente o tipo de valor que costuma reprovar numa
-- comparação de data — se `is_pelada_pro()` exigisse período futuro, o acesso
-- teria caído em silêncio.
--
-- Ler o código dos predicados responde "a regra aceita nulo?". Não responde
-- "os dados dele estão certos?". Esta migration responde a segunda, rodando o
-- predicado de verdade contra as linhas de verdade — que é a única forma de
-- afirmar sem chutar.
--
-- Fica no histórico de propósito: o resultado é a prova, e a próxima pessoa
-- que mexer em cortesia pode rodar a mesma consulta.
do $$
declare
  r record;
  v_total int := 0;
  v_pro int := 0;
begin
  raise notice '--- Assinaturas de cortesia (liberação manual) ---';

  for r in
    select
      s.scope,
      s.scope_id,
      s.status,
      s.current_period_end,
      s.provider,
      coalesce(p.name, '(conta de jogador / pelada apagada)') as nome_pelada,
      case
        when s.scope = 'pelada' then is_pelada_pro(s.scope_id)
        when s.scope = 'member' then is_member_pro(s.scope_id)
      end as pro_ativo_agora
    from subscriptions s
    left join peladas p on p.id = s.scope_id and s.scope = 'pelada'
    where coalesce(s.is_comp, false) = true
    order by s.scope, nome_pelada
  loop
    v_total := v_total + 1;
    if r.pro_ativo_agora then v_pro := v_pro + 1; end if;

    raise notice '% | % | status=% | vence=% | PRO ATIVO: %',
      r.scope,
      r.nome_pelada,
      r.status,
      coalesce(r.current_period_end::text, 'nunca (permanente)'),
      case when r.pro_ativo_agora then 'SIM' else '>>> NAO <<<' end;
  end loop;

  raise notice '--- Total de cortesias: % | com Pro ativo agora: % ---', v_total, v_pro;

  if v_total > 0 and v_pro < v_total then
    raise exception 'ATENCAO: % de % cortesias NAO estao com Pro ativo. A conversao da Stripe quebrou acesso — investigar antes de seguir.', v_total - v_pro, v_total;
  end if;

  -- Confirma também que nenhuma assinatura paga de verdade ficou órfã do
  -- provedor removido.
  perform 1 from subscriptions where provider = 'stripe' and coalesce(is_comp, false) = false;
  if found then
    raise exception 'Sobrou assinatura Stripe nao-cortesia depois da remocao da integracao.';
  end if;

  raise notice 'OK: toda cortesia esta com Pro ativo e nenhuma assinatura Stripe paga ficou orfa.';
end $$;

-- Gating do plano Pro no servidor — camada 0: o predicado.
--
-- Até aqui `is_pelada_pro`/`is_member_pro` existiam mas não eram chamadas por
-- nada: policy nenhuma, trigger nenhum, cron nenhum. O único gate real era o
-- `isPeladaPro()` do cliente. A partir das próximas migrations elas passam a
-- ser o predicado de autorização de verdade, então a definição precisa ser
-- confiável em qualquer contexto de chamada.
--
-- Mudança: `security definer`. Antes eram `sql stable` invoker, lendo
-- `subscriptions` sob o RLS de quem chamou. Dentro de uma policy de
-- organizador isso funciona por acidente (ele enxerga a própria linha de
-- assinatura), mas qualquer caminho com chamador de menos privilégio —
-- trigger em nome de outro usuário, função auxiliar, membro comum — leria
-- zero linhas e devolveria FALSO em silêncio. Para um gate, negar por falta
-- de visibilidade é o pior modo de falha possível: some com a feature de
-- quem pagou, sem erro nenhum.
--
-- Não vaza nada: o retorno é um booleano que qualquer membro da pelada já
-- pode derivar lendo `subscriptions` (policy "read accessible subscriptions"
-- de 20260812223000).
--
-- A REGRA em si não muda — mesma de 20260808110000_subscriptions_two_scopes:
-- trialing/active com período ainda válido. `past_due` fica de fora de
-- propósito: significa cobrança falhada na Stripe, não janela de graça.

create or replace function is_pelada_pro(p_pelada_id uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from subscriptions
    where scope = 'pelada' and scope_id = p_pelada_id
      and status in ('trialing', 'active')
      and (current_period_end is null or current_period_end > now())
  );
$$;

create or replace function is_member_pro(p_user_id uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from subscriptions
    where scope = 'member' and scope_id = p_user_id
      and status in ('trialing', 'active')
      and (current_period_end is null or current_period_end > now())
  );
$$;

-- Mesmo padrão de exposição de 20260812226000_remove_public_function_execution:
-- nada pra PUBLIC/anon, execute explícito só pra authenticated (as policies
-- que passam a chamar o predicado são avaliadas nesse papel).
revoke all on function is_pelada_pro(uuid) from public;
revoke all on function is_member_pro(uuid) from public;
revoke execute on function is_pelada_pro(uuid) from anon;
revoke execute on function is_member_pro(uuid) from anon;
grant execute on function is_pelada_pro(uuid) to authenticated;
grant execute on function is_member_pro(uuid) to authenticated;

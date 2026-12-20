-- Aposenta a Stripe: as linhas que sobraram viram cortesia permanente.
--
-- Confirmado com o dono em 2026-08-21: NENHUMA das assinaturas `provider =
-- 'stripe'` é cobrança real. Todas foram liberação manual feita direto no
-- banco (peladas que ele quis deixar Pro) ou registro órfão de pelada já
-- deletada. Ele quer essas peladas Pro e quer a Stripe fora do caminho.
--
-- Por que converter em vez de apagar: `is_pelada_pro()`/`is_member_pro()` leem
-- `subscriptions`, então apagar a linha TIRA o Pro — o oposto do pedido. E
-- deixá-las como estão, depois de remover o código da Stripe, faria
-- `resolveManageAction()` cair no ramo 'billing-portal' e tentar abrir um
-- portal que não existe mais ("No such customer", o mesmo defeito que
-- 20260818004000 corrigiu pro Jogador Pro do dono).
--
-- Cortesia permanente = `is_comp = true` + `current_period_end = null`.
-- `isSubscriptionLive` trata período nulo como "sempre válido", e o cliente
-- nunca tenta portal externo pra linha comp — mesmo padrão do resto.
do $$
declare
  v_afetadas int;
begin
  update subscriptions
  set is_comp = true,
      status = 'active',
      current_period_end = null,
      stripe_customer_id = 'comp_manual',
      stripe_subscription_id = coalesce(stripe_subscription_id, 'comp_legado_stripe')
  where provider = 'stripe'
    and coalesce(is_comp, false) = false;

  get diagnostics v_afetadas = row_count;
  raise notice 'Linhas Stripe convertidas em cortesia permanente: %', v_afetadas;
end $$;

-- Conferência: nenhuma linha Stripe pode sobrar dependendo de cobrança real.
-- Se sobrar, a migration falha em vez de deixar o app num meio-termo — depois
-- de remover o código da Stripe não haveria quem processasse essa linha.
do $$
declare
  v_restantes int;
begin
  select count(*) into v_restantes
  from subscriptions
  where provider = 'stripe' and coalesce(is_comp, false) = false;

  if v_restantes > 0 then
    raise exception 'Ainda existem % assinatura(s) Stripe não-cortesia. Resolver antes de aposentar a integração.', v_restantes;
  end if;
end $$;

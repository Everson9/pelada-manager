-- "Cobrança viva" é tudo que não foi cancelado — não é a mesma coisa que "Pro".
--
-- A tranca de 20260903040000 recusava o delete só com `trialing`/`active`.
-- Esses são os status de HABILITAÇÃO: o que `is_pelada_pro` considera para
-- liberar o catálogo Pro (20260808110000). Dinheiro é outra pergunta, e a
-- resposta dela já estava escrita em `supabase/functions/asaas-checkout`:
--
--   > Bloqueia qualquer status que NÃO seja cancelado — não só active/trialing.
--   > Uma assinatura `past_due` (cobrança vencida) continua VIVA na Asaas,
--   > tentando cobrar.
--
-- Aquela função aprendeu isso pagando: como `past_due` não dá Pro, o usuário
-- via o paywall de novo e comprava outra — duas assinaturas reais cobrando ao
-- mesmo tempo. Com a regra estreita aqui, uma pelada em `past_due` (ou
-- `incomplete`) podia ser apagada enquanto a Asaas seguia tentando cobrar, que
-- é exatamente o desfecho que a tranca existe para impedir.
--
-- Passa a valer o mesmo critério do checkout: só `canceled` libera o delete.
-- Uma definição de "cobrança viva", nos dois lugares que decidem sobre ela.
create or replace function public.impedir_apagar_pelada_com_cobranca()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  viva record;
begin
  select s.provider, s.status, s.stripe_subscription_id, s.asaas_subscription_id
    into viva
  from public.subscriptions s
  where s.scope = 'pelada'
    and s.scope_id = old.id
    and s.is_comp is not true
    -- Espelha `asaas-checkout`: vivo = não cancelado. `past_due` e `incomplete`
    -- continuam com cobrança em curso no provedor mesmo sem dar Pro.
    and s.status <> 'canceled'
  limit 1;

  if found then
    raise exception
      'pelada % tem assinatura paga não cancelada (% / %, status %) — cancele no provedor antes de apagar, senão a cobrança continua sem dono',
      old.id,
      viva.provider,
      coalesce(viva.stripe_subscription_id, viva.asaas_subscription_id),
      viva.status
      using errcode = 'restrict_violation';
  end if;

  return old;
end;
$$;

-- Só a CORTESIA morre junto com o alvo. A assinatura paga fica.
--
-- A migration anterior (20260903020000) apagava qualquer linha de
-- `subscriptions` quando a pelada ou a conta sumia. Para a cortesia isso é
-- limpeza — não há dinheiro envolvido, e era ela que inflava a contagem. Para
-- uma assinatura PAGA é perda: a cobrança vive no provedor (Asaas hoje, Play
-- Billing no Android a partir do AD-021), e apagar a linha local não cancela
-- nada lá. O usuário apaga a pelada, o app esquece, e a fatura continua
-- chegando — sem nenhum registro deste lado para reconciliar o webhook que
-- ainda vai vir, nem para saber a quem devolver.
--
-- Então a regra passa a ser explícita: `is_comp = true` cai junto; o resto
-- FICA, órfão de propósito. Um pagamento órfão não é sujeira, é a única prova
-- local de que existe uma cobrança viva — e é assim que ele aparece em quem
-- procurar por órfãos.
--
-- O que este arquivo NÃO faz, e precisa ser dito: ele não cancela no provedor.
-- Cancelar é chamada de rede a um terceiro, que falha, precisa de repetição e
-- não pode acontecer dentro de um gatilho de banco — travaria o delete na
-- latência da Asaas e desfaria a transação num timeout. Fica como trabalho
-- separado (pendência), e até lá a linha preservada é o que permite fazê-lo.
--
-- Nada foi perdido pela versão anterior: no momento em que ela rodou havia 0
-- assinaturas órfãs na base, conferido antes e depois do push.

create or replace function public.apagar_assinatura_da_pelada()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  delete from public.subscriptions
  where scope = 'pelada' and scope_id = old.id and is_comp = true;
  return old;
end;
$$;

create or replace function public.apagar_assinatura_do_usuario()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  delete from public.subscriptions
  where scope = 'member' and scope_id = old.id and is_comp = true;
  return old;
end;
$$;

-- Quem procura cobrança viva sem dono. É esta view que transforma a linha
-- preservada acima em tarefa: cada registro aqui é dinheiro saindo da conta de
-- alguém por um produto que não existe mais.
create or replace view public.assinaturas_pagas_orfas as
select
  s.id,
  s.scope,
  s.scope_id,
  s.provider,
  s.status,
  s.stripe_subscription_id,
  s.current_period_end,
  s.created_at
from public.subscriptions s
where s.is_comp is not true
  and (
    (s.scope = 'pelada' and not exists (select 1 from public.peladas p where p.id = s.scope_id))
    or (s.scope = 'member' and not exists (select 1 from auth.users u where u.id = s.scope_id))
  );

-- A view herda o RLS de `subscriptions` porque é `security_invoker` — sem isto
-- ela leria como dona e viraria uma porta lateral para as assinaturas de todo
-- mundo. É o mesmo defeito registrado em 30/08 ("definer lendo view invoker"),
-- pelo avesso.
alter view public.assinaturas_pagas_orfas set (security_invoker = true);

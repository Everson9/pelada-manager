-- Pelada com cobrança viva não se apaga em silêncio.
--
-- O gatilho de 20260903030000 preserva a assinatura paga quando a pelada some,
-- para não perder a prova da cobrança. Preservar, porém, só documenta o
-- problema: a fatura continua saindo na Asaas (ou no Play, pelo AD-021) e o
-- cliente segue pagando por um produto que não existe mais. Registrar isso e
-- deixar acontecer não é uma correção.
--
-- Aqui o delete passa a ser RECUSADO enquanto houver assinatura paga em
-- `trialing`/`active` — os mesmos status que `is_pelada_pro` considera vivos
-- (20260808110000). Cancelar primeiro, apagar depois. A ordem inversa é a que
-- cobra de quem já foi embora.
--
-- Custo desta escolha, dito na cara: quem apaga pela mão (hoje não há caminho
-- no app — nenhum código do produto apaga pelada) leva um erro em vez de um
-- sucesso, e precisa cancelar antes. É o desfecho barato. O outro é cobrar
-- alguém indefinidamente e descobrir pelo chargeback.
--
-- Cortesia (`is_comp`) não bloqueia nada: não há dinheiro, e ela já cai junto.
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
    and s.status in ('trialing', 'active')
  limit 1;

  if found then
    raise exception
      'pelada % tem assinatura paga viva (% / %, status %) — cancele no provedor antes de apagar, senão a cobrança continua sem dono',
      old.id,
      viva.provider,
      coalesce(viva.stripe_subscription_id, viva.asaas_subscription_id),
      viva.status
      using errcode = 'restrict_violation';
  end if;

  return old;
end;
$$;

drop trigger if exists trg_impedir_apagar_pelada_com_cobranca on public.peladas;
create trigger trg_impedir_apagar_pelada_com_cobranca
  before delete on public.peladas
  for each row execute function public.impedir_apagar_pelada_com_cobranca();

-- CONTA apagada segue permitida, de propósito, e não é esquecimento.
--
-- Apagar a própria conta é direito de eliminação (LGPD, Art. 18, VI). Um
-- gatilho que recusa o delete transformaria uma obrigação legal em erro de
-- banco. Então, para `scope='member'`, a linha continua sendo preservada e
-- aparecendo em `assinaturas_pagas_orfas` — o cancelamento no provedor é a
-- tarefa que lê essa view, não uma tranca no caminho de quem quer sair.

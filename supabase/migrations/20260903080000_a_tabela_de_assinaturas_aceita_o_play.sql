-- A tabela de assinaturas passa a caber o Google Play.
--
-- AD-021 (2026-09-02): no Android a assinatura vai por Play Billing; o site
-- continua na Asaas. A decisão dizia que "o Play vira um segundo ESCRITOR, não
-- um segundo sistema", e que faltava só uma coluna `provider` para saber quem
-- mandou cada linha. `provider` já existia — mas dois CHECKs a contradiziam:
--
--   subscriptions_provider_check        provider in ('stripe','asaas')
--   subscriptions_provider_fields_check só previa os campos de stripe/asaas
--
-- Ou seja: nenhuma linha do Play entrava, e a integração pararia no primeiro
-- insert. Este arquivo é o degrau que faltava — só o banco, sem tocar em app.
--
-- O que o Google devolve, e por que são estes campos:
--   purchase_token — o recibo. É ELE que se manda para a Play Developer API
--                    (purchases.subscriptionsv2.get) para saber se a assinatura
--                    está viva. Faz o papel de `asaas_subscription_id`.
--   product_id     — qual plano foi comprado.
--   order_id       — o identificador da transação, para conciliar com o
--                    relatório financeiro da Play. Opcional: renovação
--                    automática nem sempre traz um novo.
alter table public.subscriptions
  add column if not exists play_purchase_token text,
  add column if not exists play_product_id text,
  add column if not exists play_order_id text;

-- Um recibo do Google vale para UMA assinatura. Sem isto, o mesmo
-- `purchase_token` podia ser enviado por duas contas e destravar Pro nas duas —
-- é o ataque óbvio contra validação de recibo, e sai barato para quem tenta.
-- Mesma proteção que `asaas_subscription_id` e `stripe_subscription_id` já têm.
create unique index if not exists subscriptions_play_purchase_token_key
  on public.subscriptions (play_purchase_token)
  where play_purchase_token is not null;

alter table public.subscriptions drop constraint if exists subscriptions_provider_check;
alter table public.subscriptions
  add constraint subscriptions_provider_check
  check (provider in ('stripe', 'asaas', 'play'));

-- Cada provedor exige os campos que o tornam cancelável e conferível. Uma linha
-- sem o identificador do provedor é uma assinatura que ninguém consegue
-- cancelar depois — foi essa a lição do dia (`asaas-cancel-orphans` só funciona
-- porque a linha guarda o id).
alter table public.subscriptions drop constraint if exists subscriptions_provider_fields_check;
alter table public.subscriptions
  add constraint subscriptions_provider_fields_check
  check (
    (provider = 'stripe' and stripe_customer_id is not null and stripe_subscription_id is not null)
    or (provider = 'asaas' and asaas_customer_id is not null and asaas_subscription_id is not null)
    or (provider = 'play' and play_purchase_token is not null and play_product_id is not null)
  );

-- A fila de cobrança sem dono precisa enxergar o Play, senão uma assinatura do
-- Google apagada some do radar — e `asaas-cancel-orphans` já registra em log o
-- que não sabe cancelar, em vez de fingir que resolveu.
drop view if exists public.assinaturas_pagas_orfas;

create view public.assinaturas_pagas_orfas as
select
  s.id,
  s.scope,
  s.scope_id,
  s.provider,
  s.status,
  s.stripe_subscription_id,
  s.asaas_subscription_id,
  s.play_purchase_token,
  s.current_period_end,
  s.created_at
from public.subscriptions s
where s.is_comp is not true
  and s.status <> 'canceled'
  and (
    (s.scope = 'pelada' and not exists (select 1 from public.peladas p where p.id = s.scope_id))
    or (s.scope = 'member' and not public.conta_ainda_existe(s.scope_id))
  );

alter view public.assinaturas_pagas_orfas set (security_invoker = true);
revoke all on public.assinaturas_pagas_orfas from anon, authenticated;
grant select on public.assinaturas_pagas_orfas to service_role;

notify pgrst, 'reload schema';

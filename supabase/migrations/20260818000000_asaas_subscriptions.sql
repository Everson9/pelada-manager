-- Migração Stripe → Asaas (spec em .specs/features/asaas-migration/spec.md):
-- `subscriptions` passa a aceitar assinatura de qualquer um dos dois
-- provedores, na mesma linha/tabela — os gates Pro (`is_pelada_pro`,
-- `is_member_pro`, `isSubscriptionLive` no cliente) só olham `status`/
-- `current_period_end`, nunca uma coluna `stripe_*` ou `asaas_*`
-- diretamente, então nenhum deles precisa mudar.
--
-- stripe_customer_id/stripe_subscription_id eram NOT NULL — uma linha criada
-- pela Asaas não tem esses dois, então viram opcionais. Assinante Stripe já
-- existente continua com `provider='stripe'` (default explícito no backfill,
-- não do tipo "assume tudo é a coisa nova").

alter table subscriptions add column if not exists provider text not null default 'stripe' check (provider in ('stripe', 'asaas'));
alter table subscriptions add column if not exists asaas_customer_id text;
alter table subscriptions add column if not exists asaas_subscription_id text unique;

alter table subscriptions alter column stripe_customer_id drop not null;
alter table subscriptions alter column stripe_subscription_id drop not null;

-- Toda linha existente até aqui é Stripe — explícito, não fica só no default.
update subscriptions set provider = 'stripe' where provider is null;

-- Uma linha só pode pertencer a um provedor por vez: ou tem os dois campos
-- stripe_* preenchidos, ou os dois asaas_*, nunca mistura nem fica com os
-- quatro nulos.
alter table subscriptions drop constraint if exists subscriptions_provider_fields_check;
alter table subscriptions add constraint subscriptions_provider_fields_check check (
  (provider = 'stripe' and stripe_customer_id is not null and stripe_subscription_id is not null)
  or
  (provider = 'asaas' and asaas_customer_id is not null and asaas_subscription_id is not null)
);

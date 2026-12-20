-- Prepara `subscriptions` pro terceiro provedor (AD-021, STATE.md 2026-09-02):
-- Android passa a vender Pro via Google Play Billing; site continua na Asaas.
-- Só o schema — a integração de verdade (compra no app + validação de recibo
-- na API do Google) é tarefa separada, ainda não implementada.
--
-- Segue o mesmo padrão da migração Asaas (20260818000000): amplia o `check`
-- de provider em vez de trocar, e cada provedor tem seus próprios campos de
-- identidade, nunca compartilhados.

alter table subscriptions drop constraint if exists subscriptions_provider_check;
alter table subscriptions add constraint subscriptions_provider_check check (provider in ('stripe', 'asaas', 'google_play'));

-- Google Play não tem "customer id": uma assinatura é identificada pelo
-- purchaseToken (rotaciona em upgrade/downgrade/resubscribe) e pelo
-- productId do plano comprado.
alter table subscriptions add column if not exists google_play_purchase_token text unique;
alter table subscriptions add column if not exists google_play_product_id text;

-- Mesma regra da Asaas: uma linha pertence a exatamente um provedor, nunca
-- mistura campos de provedores diferentes nem fica com todos nulos.
alter table subscriptions drop constraint if exists subscriptions_provider_fields_check;
alter table subscriptions add constraint subscriptions_provider_fields_check check (
  (provider = 'stripe' and stripe_customer_id is not null and stripe_subscription_id is not null)
  or
  (provider = 'asaas' and asaas_customer_id is not null and asaas_subscription_id is not null)
  or
  (provider = 'google_play' and google_play_purchase_token is not null and google_play_product_id is not null)
);

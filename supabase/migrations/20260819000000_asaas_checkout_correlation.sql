-- Achado testando de verdade (2026-08-18/19): o checkout hospedado da Asaas
-- NÃO copia o externalReference do checkout pra dentro da assinatura que ele
-- cria depois do pagamento — GET /v3/subscriptions?externalReference=...
-- sempre vem vazio pra assinatura vinda de checkout, mesmo mandando o campo
-- certinho na criação. Ia acontecer com TODO assinante novo, não só o teste.
--
-- Correlação nova, mais confiável: `customer` (id do cliente Asaas) aparece
-- em todo evento — checkout e assinatura, diferente do externalReference que
-- só é confirmado no request, nunca visto de volta num payload de webhook.
-- Tabela própria (não a `subscriptions` real) pra não violar
-- subscriptions_provider_fields_check nem poluir a UI com linha incompleta:
-- asaas-checkout grava aqui o id do checkout ANTES de mandar o link pro
-- usuário; CHECKOUT_CREATED completa o customer_id; SUBSCRIPTION_CREATED/
-- UPDATED usa esse customer_id pra achar o scope/scopeId quando
-- externalReference não vier (o caminho normal agora, não mais exceção).
-- Linha vira lixo depois de resolvida — sem índice de limpeza por ora,
-- volume é baixo.
create table asaas_pending_checkouts (
  asaas_checkout_id text primary key,
  scope text not null check (scope in ('pelada', 'member')),
  scope_id uuid not null,
  asaas_customer_id text,
  created_at timestamptz not null default now()
);

alter table asaas_pending_checkouts enable row level security;
-- Sem policy nenhuma pra authenticated/anon: só service role (Edge
-- Functions) lê e escreve aqui, ninguém no cliente precisa disso.
revoke all on asaas_pending_checkouts from anon, authenticated;

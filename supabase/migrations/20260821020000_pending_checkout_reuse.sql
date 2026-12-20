-- Evita cobrança dupla reaproveitando o checkout pendente.
--
-- A trava de duplicidade do `asaas-checkout` consulta `subscriptions`, tabela
-- que só é escrita pelo WEBHOOK, depois do pagamento. O cenário que já
-- aconteceu de verdade: o usuário paga o checkout 1, o webhook atrasa ou
-- falha, ele volta pro app, ainda vê o paywall e assina de novo. A Asaas cria
-- uma SEGUNDA assinatura real (R$82/mês) e a primeira vira órfã — some do app
-- e continua cobrando sozinha.
--
-- Guardando o link do checkout, a função pode devolver o MESMO link enquanto
-- ele estiver fresco, em vez de criar outra assinatura.
alter table asaas_pending_checkouts add column if not exists checkout_url text;
alter table asaas_pending_checkouts add column if not exists resolved_at timestamptz;

-- Busca por scope + recência é o caminho quente da função.
create index if not exists asaas_pending_checkouts_scope_idx
  on asaas_pending_checkouts (scope, scope_id, created_at desc);

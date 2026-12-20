-- Idempotência do webhook da Asaas.
--
-- A Asaas reenvia evento quando não recebe confirmação — é comportamento
-- normal dela, não erro. Hoje o webhook trata o reenvio como um evento novo e
-- executa tudo de novo. O estrago concreto: um `PAYMENT_CONFIRMED` antigo
-- reenviado sobre uma assinatura já cancelada volta a marcar `status='active'`
-- (`upsertPayment`), ressuscitando acesso pago de quem cancelou.
--
-- Guardar o id do evento e recusar repetido resolve a classe inteira, não só
-- esse caso.
create table if not exists asaas_webhook_events (
  event_id text primary key,
  event text,
  -- id do objeto (payment/subscription) que o evento carregava, só pra
  -- investigar depois. Nenhuma decisão lê esta coluna.
  object_id text,
  received_at timestamptz not null default now()
);

-- Só a service role escreve (é a chave que a Edge Function usa). Sem policy,
-- o RLS fecha pra anon/authenticated — o cliente não tem o que fazer aqui, e
-- poder apagar uma linha destas seria poder reprocessar um evento à vontade.
alter table asaas_webhook_events enable row level security;
revoke all on table asaas_webhook_events from anon, authenticated;

-- A tabela só cresce, e o que interessa é o passado recente: reenvio da Asaas
-- acontece em minutos/horas, não em meses. O índice permite a limpeza
-- periódica sem varrer tudo.
create index if not exists asaas_webhook_events_received_at_idx
  on asaas_webhook_events (received_at desc);

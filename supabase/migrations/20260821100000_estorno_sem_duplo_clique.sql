-- Trava de duplo estorno.
--
-- `asaas-refund-payment` chamava `POST /payments/{id}/refund` sem nenhuma
-- verificação de já ter sido chamado. A trava existente é só de tela
-- (`refundingPaymentId` no /admin), e tela não é trava: dois toques antes do
-- estado do React commitar, duas abas abertas, ou uma retentativa de rede
-- passam por cima. Do outro lado tem dinheiro saindo de verdade.
--
-- Verificar o status em `subscription_payments` antes de chamar não resolve
-- sozinho — entre ler "ainda não estornado" e a Asaas responder existe uma
-- janela, e é exatamente nela que o duplo clique cai. O insert numa tabela com
-- PK é atômico: quem conseguir inserir é quem estorna, e o perdedor recebe o
-- erro de chave duplicada em vez de chamar a Asaas.
--
-- Tabela própria em vez de um status 'REFUNDING' em `subscription_payments`:
-- aquela coluna espelha os status da Asaas e é lida pelo painel financeiro
-- (`refresh-platform-financials` soma gross por CONFIRMED/RECEIVED/REFUNDED).
-- Um status inventado sumiria da receita bruta enquanto o estorno estivesse em
-- voo, mexendo no número por causa de um detalhe de concorrência.
create table if not exists asaas_refund_locks (
  asaas_payment_id text primary key,
  requested_by uuid,
  requested_at timestamptz not null default now()
);

-- Só a service role escreve (a Edge Function). Poder apagar uma linha destas
-- seria poder estornar de novo.
alter table asaas_refund_locks enable row level security;
revoke all on table asaas_refund_locks from anon, authenticated;

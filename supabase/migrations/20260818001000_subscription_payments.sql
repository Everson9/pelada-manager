-- Extrato de cobranças pro usuário ver dentro do app (não é exigência legal
-- isolada, mas decorre do dever de informação clara do CDC art. 6º — e é o
-- que o dono pediu explicitamente). Populada pelos eventos PAYMENT_* do
-- webhook Asaas (asaas-webhook), uma linha por cobrança gerada, atualizada
-- conforme muda de status (pendente → paga/vencida/reembolsada).
create table if not exists subscription_payments (
  id uuid primary key default gen_random_uuid(),
  scope text not null check (scope in ('pelada', 'member')),
  scope_id uuid not null,
  asaas_subscription_id text not null,
  asaas_payment_id text not null unique,
  value numeric(10, 2) not null,
  net_value numeric(10, 2),
  status text not null,
  billing_type text,
  due_date date,
  payment_date date,
  invoice_url text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists subscription_payments_scope_idx on subscription_payments (scope, scope_id, due_date desc);

alter table subscription_payments enable row level security;

-- Mesma regra de leitura de subscriptions: organizador da pelada, ou o
-- próprio dono da conta (member). Nunca authenticated genérico, nunca anon.
create policy "read own or organizer" on subscription_payments for select
  using (
    (scope = 'pelada' and is_pelada_organizer(scope_id))
    or (scope = 'member' and scope_id = auth.uid())
  );

-- Só a Service Role escreve (via Edge Function) — sem policy de insert/update
-- pra authenticated/anon, mesmo padrão de `subscriptions`.

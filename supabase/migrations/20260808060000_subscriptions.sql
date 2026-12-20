-- Assinatura (Stripe): 1 plano unico "Pro" pode ser comprado com 2
-- escopos diferentes — por pelada (organizador destrava Financeiro/
-- Mural/etc + peladas ilimitadas) ou por conta (jogador comum destrava
-- perks pessoais, ainda a construir). Nunca escrito pelo client direto
-- (mesmo trust boundary de notifications/pelada_history) — só a Edge
-- Function stripe-webhook, via service role, faz upsert aqui.
create table subscriptions (
  id uuid primary key default gen_random_uuid(),
  scope text not null check (scope in ('pelada', 'member')),
  scope_id uuid not null, -- pelada_id (scope='pelada') ou user_id (scope='member')
  stripe_customer_id text not null,
  stripe_subscription_id text not null unique,
  status text not null check (status in ('trialing', 'active', 'past_due', 'canceled', 'incomplete')),
  trial_end timestamptz,
  current_period_end timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index subscriptions_scope_idx on subscriptions (scope, scope_id);

alter table subscriptions enable row level security;

create policy "member reads own subscription" on subscriptions for select
  using (scope = 'member' and scope_id = auth.uid());
create policy "organizer reads pelada subscription" on subscriptions for select
  using (scope = 'pelada' and is_pelada_organizer(scope_id));

-- Reusable entitlement checks — used by future RLS on gated tables and by
-- the client (exposed via a plain select for now, these are for server-side
-- policies/functions that need the check without round-tripping to the app).
create or replace function is_pelada_pro(p_pelada_id uuid)
returns boolean language sql stable as $$
  select exists (
    select 1 from subscriptions
    where scope = 'pelada' and scope_id = p_pelada_id
      and status in ('trialing', 'active')
      and (current_period_end is null or current_period_end > now())
  );
$$;

create or replace function is_member_pro(p_user_id uuid)
returns boolean language sql stable as $$
  select exists (
    select 1 from subscriptions
    where scope = 'member' and scope_id = p_user_id
      and status in ('trialing', 'active')
      and (current_period_end is null or current_period_end > now())
  );
$$;

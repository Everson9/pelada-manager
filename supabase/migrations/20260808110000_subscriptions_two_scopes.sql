-- Volta pro desenho de 2 escopos, mas com a autorização certa desta vez
-- (fase anterior só deixava o owner_id literal comprar/contar; qualquer
-- organizador — dono OU diretoria — deveria poder):
--
-- - scope='pelada': assinatura é DA PELADA (scope_id = pelada_id), não da
--   conta de quem comprou. Destrava Financeiro/Mural/Cobranças/etc só
--   pra essa pelada específica — outras peladas da mesma conta continuam
--   free. Qualquer organizador da pelada (dono ou diretoria) pode comprar.
-- - scope='member': assinatura é DA CONTA (scope_id = user_id), destrava
--   só perks pessoais do jogador (métricas exclusivas, carta cosmética —
--   features futuras, ainda não construídas).
--
-- Sem dado real ainda (nenhuma assinatura de teste sobreviveu às
-- reformulações anteriores de forma que valha preservar), recriando do
-- zero de novo.
drop function if exists is_pelada_pro(uuid);
drop function if exists is_member_pro(uuid);
drop table if exists subscriptions;

create table subscriptions (
  id uuid primary key default gen_random_uuid(),
  scope text not null check (scope in ('pelada', 'member')),
  scope_id uuid not null,
  stripe_customer_id text not null,
  stripe_subscription_id text not null unique,
  status text not null check (status in ('trialing', 'active', 'past_due', 'canceled', 'incomplete')),
  trial_end timestamptz,
  current_period_end timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (scope, scope_id)
);

create index subscriptions_scope_idx on subscriptions (scope, scope_id);

alter table subscriptions enable row level security;

-- Qualquer organizador (dono OU diretoria, via is_pelada_organizer já
-- existente) pode ver o status de uma assinatura 'pelada' — é uma
-- ferramenta compartilhada do time de gestão, não segredo de um só.
create policy "organizer reads pelada subscription" on subscriptions for select
  using (scope = 'pelada' and is_pelada_organizer(scope_id));
create policy "member reads own subscription" on subscriptions for select
  using (scope = 'member' and scope_id = auth.uid());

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

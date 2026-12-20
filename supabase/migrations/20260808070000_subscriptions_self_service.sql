-- Redesign: assinatura Pro é sempre "pra si mesmo" (qualquer conta pode
-- assinar, sem checar se é dono de pelada nenhuma — o intuito é deixar
-- qualquer um que estiver explorando o app decidir virar Pro na hora,
-- não só quem já administra algo). O que a assinatura destrava depende
-- de contexto na hora de checar, não de quem tinha permissão pra comprar:
-- se a conta é dona de uma pelada, aquela pelada destrava Financeiro/
-- Mural/etc; a conta em si sempre destrava os perks pessoais dela.
--
-- Sem dado real ainda (nenhuma assinatura chegou a se completar em modo
-- teste), então recriar do zero em vez de migrar linha a linha.
drop function if exists is_pelada_pro(uuid);
drop function if exists is_member_pro(uuid);
drop table if exists subscriptions;

create table subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null unique references auth.users(id) on delete cascade,
  stripe_customer_id text not null,
  stripe_subscription_id text not null unique,
  status text not null check (status in ('trialing', 'active', 'past_due', 'canceled', 'incomplete')),
  trial_end timestamptz,
  current_period_end timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table subscriptions enable row level security;

create policy "user reads own subscription" on subscriptions for select
  using (user_id = auth.uid());

create or replace function is_member_pro(p_user_id uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from subscriptions
    where user_id = p_user_id
      and status in ('trialing', 'active')
      and (current_period_end is null or current_period_end > now())
  );
$$;

-- SECURITY DEFINER + só retorna um boolean: um membro comum (não o dono)
-- consegue checar "essa pelada é Pro?" sem enxergar a assinatura privada
-- de outra conta (a policy de select acima bloquearia isso pra qualquer
-- um que não seja o próprio assinante).
create or replace function is_pelada_pro(p_pelada_id uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce(
    (select is_member_pro(owner_id) from peladas where id = p_pelada_id),
    false
  );
$$;

revoke all on function is_member_pro(uuid) from public;
revoke all on function is_pelada_pro(uuid) from public;
grant execute on function is_member_pro(uuid) to authenticated;
grant execute on function is_pelada_pro(uuid) to authenticated;

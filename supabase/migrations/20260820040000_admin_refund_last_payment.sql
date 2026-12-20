-- Pedido do dono (2026-08-20): reembolsar sem depender de entrar no painel
-- da Asaas. admin_get_subscription_details() ganha a última cobrança
-- CONFIRMED/RECEIVED de cada assinante Asaas, pra UI decidir se mostra o
-- botão "Reembolsar" (só faz sentido pra assinatura Asaas com cobrança
-- ainda não estornada).
-- Postgres não deixa CREATE OR REPLACE mudar a assinatura de colunas de
-- RETURNS TABLE — precisa dropar antes.
drop function if exists admin_get_subscription_details();

create function admin_get_subscription_details()
returns table (
  scope text,
  scope_id uuid,
  status text,
  provider text,
  is_comp boolean,
  label text,
  current_period_end timestamptz,
  last_asaas_payment_id text,
  last_payment_value_cents integer,
  last_payment_status text,
  last_payment_date date
)
language plpgsql
security definer
stable
set search_path = public, auth
as $$
begin
  if not is_platform_admin() then raise exception 'sem permissão'; end if;

  return query
    select
      s.scope,
      s.scope_id,
      s.status,
      s.provider,
      s.is_comp,
      coalesce(p.name, u.email, 'pelada/membro removido') as label,
      s.current_period_end,
      lp.asaas_payment_id,
      case when lp.value is not null then round(lp.value * 100)::int else null end,
      lp.status,
      lp.payment_date
    from subscriptions s
    left join peladas p on s.scope = 'pelada' and p.id = s.scope_id
    left join auth.users u on s.scope = 'member' and u.id = s.scope_id
    left join lateral (
      select sp.asaas_payment_id, sp.value, sp.status, sp.payment_date
      from subscription_payments sp
      where sp.scope = s.scope and sp.scope_id = s.scope_id
        and sp.status in ('CONFIRMED', 'RECEIVED')
      order by sp.payment_date desc nulls last
      limit 1
    ) lp on s.provider = 'asaas'
    order by s.is_comp asc, s.scope, s.status;
end;
$$;

-- DROP FUNCTION não preserva grants — reaplica os da definição original
-- (20260818003000_subscription_comp_flag.sql).
revoke all on function admin_get_subscription_details() from public;
grant execute on function admin_get_subscription_details() to authenticated;

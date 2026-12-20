-- Sinaliza assinaturas liberadas manualmente (cortesia/teste do dono), não
-- clientes reais pagando. Achado em 2026-08-18: dos registros Stripe
-- existentes, 2 apontam pra peladas já deletadas (lixo órfão, sem efeito) e
-- os outros 2 são liberações manuais do próprio dono (Aposentados FC e
-- Pelada Teste) — nenhum assinante Stripe externo de verdade.
alter table subscriptions add column is_comp boolean not null default false;

update subscriptions
set is_comp = true
where stripe_customer_id like 'comp_%' or stripe_customer_id like 'cus_TESTE%';

create or replace function admin_get_subscription_details()
returns table (
  scope text,
  scope_id uuid,
  status text,
  provider text,
  is_comp boolean,
  label text,
  current_period_end timestamptz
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
      s.current_period_end
    from subscriptions s
    left join peladas p on s.scope = 'pelada' and p.id = s.scope_id
    left join auth.users u on s.scope = 'member' and u.id = s.scope_id
    order by s.is_comp asc, s.scope, s.status;
end;
$$;

revoke all on function admin_get_subscription_details() from public;
grant execute on function admin_get_subscription_details() to authenticated;

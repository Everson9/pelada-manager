alter table public.peladas add column if not exists financeiro_transparente boolean not null default false;

create or replace function public.get_pelada_cash_summary(p_pelada_id uuid)
returns table (saldo numeric, entradas_mes numeric, saidas_mes numeric, balanco_mes numeric)
language plpgsql security definer set search_path = public
as $$
declare v_allowed boolean; v_month date := date_trunc('month', current_date)::date;
begin
  select is_pelada_organizer(p_pelada_id) or (financeiro_transparente and is_pelada_member(p_pelada_id)) into v_allowed from peladas where id = p_pelada_id;
  if not coalesce(v_allowed, false) then raise exception 'Sem acesso ao resumo financeiro desta pelada'; end if;
  return query with ledger as (
    select tipo, valor::numeric, data from caixa_lancamentos where pelada_id = p_pelada_id
    union all select 'entrada', coalesce(p.mensalista_valor, 0), mp.pago_em::date from mensalista_pagamentos mp join peladas p on p.id=mp.pelada_id where mp.pelada_id=p_pelada_id and mp.pago_em is not null
    union all select 'entrada', coalesce(dp.valor, p.diarista_valor, 0), dp.pago_em::date from diarista_pagamentos dp join peladas p on p.id=dp.pelada_id where dp.pelada_id=p_pelada_id and dp.pago_em is not null
  ) select coalesce(sum(case when tipo='entrada' then valor else -valor end),0), coalesce(sum(case when tipo='entrada' and data>=v_month then valor end),0), coalesce(sum(case when tipo='saida' and data>=v_month then valor end),0), coalesce(sum(case when tipo='entrada' and data>=v_month then valor else -valor end),0) from ledger;
end; $$;
revoke all on function public.get_pelada_cash_summary(uuid) from public;
grant execute on function public.get_pelada_cash_summary(uuid) to authenticated;

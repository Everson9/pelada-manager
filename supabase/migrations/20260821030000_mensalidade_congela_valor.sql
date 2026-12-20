-- Mensalidade paga passa a guardar QUANTO foi pago.
--
-- `mensalista_pagamentos` só registrava que houve pagamento; o valor era lido
-- de `peladas.mensalista_valor` — o valor de HOJE. Subir a mensalidade de R$80
-- pra R$100 reprecificava retroativamente todo o histórico: saldo do caixa,
-- gráfico dos últimos 6 meses, totais por ano e "entradas do mês" mudavam
-- sozinhos. As diárias já faziam certo (`diarista_pagamentos.valor`); as
-- mensalidades ficaram de fora.
alter table mensalista_pagamentos add column if not exists valor numeric(10, 2);

-- Backfill com o valor atual: é a única informação que existe pro passado.
-- Não é exato, mas congela o número de hoje em vez de deixá-lo continuar
-- mudando a cada reajuste daqui pra frente.
update mensalista_pagamentos mp
set valor = p.mensalista_valor
from peladas p
where p.id = mp.pelada_id
  and mp.valor is null
  and mp.pago_em is not null;

-- O resumo de caixa do servidor tinha o MESMO defeito na linha das
-- mensalidades (lia `p.mensalista_valor` por join). Corpo idêntico ao de
-- `20260812233000_fix_cash_summary_balanco_mes.sql` — inclusive a correção do
-- `balanco_mes` e o comentário das subconsultas escalares —, mudando APENAS o
-- `coalesce` da mensalidade pra preferir o valor congelado no pagamento.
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
    union all select 'entrada', coalesce(mp.valor, p.mensalista_valor, 0), mp.pago_em::date from mensalista_pagamentos mp join peladas p on p.id=mp.pelada_id where mp.pelada_id=p_pelada_id and mp.pago_em is not null
    union all select 'entrada', coalesce(dp.valor, p.diarista_valor, 0), dp.pago_em::date from diarista_pagamentos dp join peladas p on p.id=dp.pelada_id where dp.pelada_id=p_pelada_id and dp.pago_em is not null
  )
  -- Scalar subqueries instead of a plain aggregate SELECT ... FROM ledger:
  -- an aggregate with no GROUP BY always yields exactly one row even over
  -- an empty ledger (coalesce covers the NULL), which a JOIN/GROUP BY form
  -- would not — an empty ledger would silently return zero rows instead of
  -- one row of zeros.
  select
    coalesce((select sum(case when tipo='entrada' then valor else -valor end) from ledger), 0),
    coalesce((select sum(valor) from ledger where tipo='entrada' and data >= v_month), 0),
    coalesce((select sum(valor) from ledger where tipo='saida' and data >= v_month), 0),
    coalesce((select sum(valor) from ledger where tipo='entrada' and data >= v_month), 0)
      - coalesce((select sum(valor) from ledger where tipo='saida' and data >= v_month), 0);
end; $$;
revoke all on function public.get_pelada_cash_summary(uuid) from public;
revoke execute on function public.get_pelada_cash_summary(uuid) from anon;
grant execute on function public.get_pelada_cash_summary(uuid) to authenticated;

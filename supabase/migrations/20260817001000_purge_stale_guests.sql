-- Convidado sem diária baixada some sozinho depois de 30 dias.
--
-- Hoje o convidado (is_guest=true) só é apagado quando a diretoria dá baixa
-- na diária dele (trg_delete_paid_guest, migration 20260809140000). Se isso
-- nunca acontece — esqueceram, pagou em dinheiro e ninguém marcou — o
-- registro fica pra sempre. Decisão do dono (2026-08-17): aceitar perder o
-- rastro da dívida não cobrada depois de 30 dias em troca de não acumular
-- convidado esquecido indefinidamente. Mesma janela que o app já usa em
-- outro lugar pra decisão parecida (fluxo legado de e-mail).
create or replace function purge_stale_unpaid_guests()
returns integer language plpgsql security definer set search_path = public as $$
declare v_purged integer;
begin
  with candidates as (
    select m.id
      from members m
     where m.is_guest = true
       and m.created_at < now() - interval '30 days'
       and not exists (
         select 1 from diarista_pagamentos dp
          where dp.member_id = m.id and dp.pago_em is not null
       )
  )
  delete from members where id in (select id from candidates);
  get diagnostics v_purged = row_count;
  return v_purged;
end;
$$;

revoke all on function purge_stale_unpaid_guests() from public;
revoke execute on function purge_stale_unpaid_guests() from anon, authenticated;

select cron.schedule(
  'purge-stale-guests',
  '0 6 * * *', -- uma vez por dia, de madrugada (horário UTC)
  $$select purge_stale_unpaid_guests();$$
);

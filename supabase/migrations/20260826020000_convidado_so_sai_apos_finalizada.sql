-- Convidado pago só é apagado depois que a rodada dele terminou.
--
-- `trg_delete_paid_guest` (20260809140000) apagava o convidado no instante em
-- que `pago_em` era gravado, sem olhar em que pé estava a rodada. Enquanto a
-- única porta pra gravar `pago_em` era o Financeiro, isso quase nunca mordia:
-- o dono liquidava a diária depois do jogo.
--
-- O A4 (baixa ao confirmar presença, 737c6aa) abriu uma porta nova, e ela grava
-- `pago_em` no momento da CONFIRMAÇÃO — antes da bola rolar. Resultado: o dono
-- confirma o convidado, aceita dar baixa, e o convidado é apagado na hora.
-- `event_participants` cascateia, então ele some da rodada que acabou de entrar.
--
-- Mesma família do defeito da cota de gol: um campo ganhou escritor novo e um
-- leitor antigo continuou lendo com o significado velho.
--
-- Decisão do dono (25/08): o convidado só sai quando as DUAS coisas valem —
-- ele pagou E a rodada dele foi finalizada. Amarrar em `finalizada` é seguro
-- porque iniciar a rodada não mexe em `events.status`, e finalizar é caminho
-- só de ida (não existe reabrir).

-- 1) A baixa só apaga se a rodada já acabou.
create or replace function trg_delete_paid_guest()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.pago_em is not null
     and exists (select 1 from events e where e.id = new.event_id and e.status = 'finalizada')
  then
    delete from members where id = new.member_id and is_guest = true;
  end if;
  return new;
end;
$$;

-- 2) O caminho comum é o inverso: paga antes, finaliza depois. Sem este
--    gatilho, o convidado que pagou com a rodada aberta nunca sairia.
create or replace function trg_delete_paid_guests_on_finalizada()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.status = 'finalizada' and coalesce(old.status, '') <> 'finalizada' then
    delete from members m
     where m.is_guest = true
       and exists (
         select 1 from diarista_pagamentos dp
          where dp.event_id = new.id and dp.member_id = m.id and dp.pago_em is not null
       );
  end if;
  return new;
end;
$$;

drop trigger if exists delete_paid_guests_on_finalizada_trigger on events;
create trigger delete_paid_guests_on_finalizada_trigger
  after update of status on events
  for each row execute function trg_delete_paid_guests_on_finalizada();

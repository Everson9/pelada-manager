-- Financeiro: notify the player themselves when the diretoria gives baixa
-- (confirms payment) on their mensalidade or diária — today they only find
-- out by opening "Minha cobrança" and noticing the status changed.

alter table notifications drop constraint if exists notifications_type_check;
alter table notifications add constraint notifications_type_check check (
  type in (
    'confirmation', 'round_opened', 'round_cancelled', 'payment_reminder',
    'monthly_payment_open', 'monthly_due_reminder', 'monthly_payment_overdue',
    'round_finished', 'payment_confirmed'
  )
);

create or replace function trg_notify_mensalista_payment_confirmed()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_user_id uuid;
  v_pelada_name text;
  v_valor numeric;
  v_title text;
  v_body text;
begin
  if new.pago_em is null or (tg_op = 'UPDATE' and old.pago_em is not null) then
    return new;
  end if;
  select m.user_id, p.name, p.mensalista_valor into v_user_id, v_pelada_name, v_valor
    from members m join peladas p on p.id = m.pelada_id where m.id = new.member_id;
  if v_user_id is null then return new; end if;
  v_title := 'Mensalidade confirmada';
  v_body := v_pelada_name || ': baixa dada na mensalidade de ' || to_char(new.competencia, 'MM/YYYY')
    || ' (+R$ ' || coalesce(to_char(v_valor, 'FM999G999G990D00'), '—') || ').';
  insert into notifications (user_id, pelada_id, type, title, body)
    values (v_user_id, (select pelada_id from members where id = new.member_id), 'payment_confirmed', v_title, v_body);
  perform notif_fire_push(v_user_id, v_title, v_body);
  return new;
end;
$$;

drop trigger if exists notify_mensalista_payment_confirmed on mensalista_pagamentos;
create trigger notify_mensalista_payment_confirmed
  after insert or update on mensalista_pagamentos
  for each row execute function trg_notify_mensalista_payment_confirmed();

create or replace function trg_notify_diarista_payment_confirmed()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_user_id uuid;
  v_pelada_name text;
  v_title text;
  v_body text;
begin
  if new.pago_em is null or (tg_op = 'UPDATE' and old.pago_em is not null) then
    return new;
  end if;
  select m.user_id, p.name into v_user_id, v_pelada_name
    from members m join peladas p on p.id = m.pelada_id where m.id = new.member_id;
  if v_user_id is null then return new; end if;
  v_title := 'Diária confirmada';
  v_body := v_pelada_name || ': baixa dada na diária desta rodada (+R$ '
    || coalesce(to_char(new.valor, 'FM999G999G990D00'), '—') || ').';
  insert into notifications (user_id, pelada_id, event_id, type, title, body)
    values (v_user_id, new.pelada_id, new.event_id, 'payment_confirmed', v_title, v_body);
  perform notif_fire_push(v_user_id, v_title, v_body);
  return new;
end;
$$;

drop trigger if exists notify_diarista_payment_confirmed on diarista_pagamentos;
create trigger notify_diarista_payment_confirmed
  after insert or update on diarista_pagamentos
  for each row execute function trg_notify_diarista_payment_confirmed();

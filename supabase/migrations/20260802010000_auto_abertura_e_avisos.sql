-- Restante do backlog "notificações e abertura automática" (2026-07-29):
--   1. Abertura automática configurável por pelada (dia da semana + hora).
--      Segue o MESMO padrão já usado por check_payment_reminders — sem
--      pg_cron (recusado antes pelo usuário), disparo oportunista: o client
--      chama auto_open_peladas() a cada pullRemote, igual já faz com
--      check_payment_reminders(). Só dispara de fato quando alguém com o
--      app aberto sincronizar depois do horário agendado — mesma limitação
--      já documentada pros lembretes de pagamento.
--   2. Adiar pelada (postpone_event) — muda data/hora sem cancelar/recriar.
--   3. Notificação quando o local muda numa rodada já aberta.
--   4. Notificação de prazo de confirmação chegando (distinta do
--      payment_reminder existente, que já avisa quem tá na fila sem pagar —
--      esta aqui mira quem nem confirmou ainda).

-- 1. Abertura automática -------------------------------------------------

alter table peladas add column if not exists auto_abertura_enabled boolean not null default false;
-- 0=domingo .. 6=sábado, mesma convenção do extract(dow from ...) do Postgres.
alter table peladas add column if not exists auto_abertura_dia_semana int check (auto_abertura_dia_semana between 0 and 6);
alter table peladas add column if not exists auto_abertura_hora text;
alter table peladas add column if not exists auto_abertura_last_fired_at timestamptz;

create or replace function auto_open_peladas()
returns void language plpgsql security definer set search_path = public as $$
declare
  p record;
  v_today date;
  v_candidate_date date;
  v_target timestamptz;
  v_has_active boolean;
  v_event_id uuid;
begin
  for p in
    select * from peladas
    where auto_abertura_enabled and auto_abertura_dia_semana is not null and auto_abertura_hora is not null
  loop
    v_today := timezone('America/Recife', now())::date;

    select (v_today - n) into v_candidate_date
      from generate_series(0, 6) as n
      where extract(dow from (v_today - n)) = p.auto_abertura_dia_semana
      order by n asc
      limit 1;
    if v_candidate_date is null then continue; end if;

    v_target := (v_candidate_date::text || ' ' || p.auto_abertura_hora)::timestamp at time zone 'America/Recife';
    if v_target > now() then continue; end if;
    if p.auto_abertura_last_fired_at is not null and p.auto_abertura_last_fired_at >= v_target then continue; end if;

    select exists(select 1 from events where pelada_id = p.id and status is distinct from 'finalizada')
      into v_has_active;
    if v_has_active then
      -- Round already open/in progress/drafted this cycle — auto-abertura
      -- only ever creates the NEXT round, never touches a live one.
      update peladas set auto_abertura_last_fired_at = v_target where id = p.id;
      continue;
    end if;

    insert into events (id, pelada_id, date, hora, local, valor, status, capacidade, aberta_em)
    values (
      gen_random_uuid(), p.id, v_candidate_date::text,
      coalesce(p.default_hora, ''), coalesce(p.default_local, ''), coalesce(p.default_valor, 0),
      'aberta', p.default_capacidade, now()
    )
    returning id into v_event_id;

    update peladas set auto_abertura_last_fired_at = v_target where id = p.id;
  end loop;
end;
$$;

revoke all on function auto_open_peladas() from public;
revoke execute on function auto_open_peladas() from anon;
grant execute on function auto_open_peladas() to authenticated;

-- 2. Adiar pelada ---------------------------------------------------------

create or replace function postpone_event(p_event_id uuid, p_new_date text, p_new_hora text default null)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_pelada_id uuid;
begin
  select pelada_id into v_pelada_id from events where id = p_event_id;
  if v_pelada_id is null then raise exception 'rodada não encontrada'; end if;
  if not is_pelada_organizer(v_pelada_id) then raise exception 'sem permissão'; end if;

  update events
     set date = p_new_date,
         hora = coalesce(p_new_hora, hora)
   where id = p_event_id;
end;
$$;

revoke all on function postpone_event(uuid, text, text) from public;
revoke execute on function postpone_event(uuid, text, text) from anon;
grant execute on function postpone_event(uuid, text, text) to authenticated;

-- 3 & Notificações de local/data mudando numa rodada ativa -----------------

alter table notifications drop constraint if exists notifications_type_check;
alter table notifications add constraint notifications_type_check check (
  type in (
    'confirmation', 'round_opened', 'round_cancelled', 'payment_reminder',
    'monthly_payment_open', 'monthly_due_reminder', 'monthly_payment_overdue',
    'round_finished', 'round_postponed', 'round_local_changed',
    'confirmation_deadline_reminder'
  )
);

create or replace function trg_notify_on_round_updated()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor_user_id uuid;
  v_title text;
  v_body text;
  r record;
begin
  if new.status not in ('aberta', 'em_jogo') then
    return new;
  end if;

  begin
    v_actor_user_id := coalesce(auth.uid(), '00000000-0000-0000-0000-000000000000'::uuid);

    if old.local is distinct from new.local and new.local is not null and new.local <> '' then
      v_title := 'Local mudou';
      v_body := 'A rodada de ' || new.date || ' agora é em ' || new.local || '.';
      for r in select * from notif_recipients(new.pelada_id, v_actor_user_id) loop
        insert into notifications (user_id, pelada_id, event_id, type, title, body)
        values (r.user_id, new.pelada_id, new.id, 'round_local_changed', v_title, v_body);
        perform notif_fire_push(r.user_id, v_title, v_body);
      end loop;
    end if;

    if old.date is distinct from new.date then
      v_title := 'Pelada adiada';
      v_body := 'A rodada mudou de data — agora é ' || new.date || (case when new.hora is not null and new.hora <> '' then ' às ' || new.hora else '' end) || '.';
      for r in select * from notif_recipients(new.pelada_id, v_actor_user_id) loop
        insert into notifications (user_id, pelada_id, event_id, type, title, body)
        values (r.user_id, new.pelada_id, new.id, 'round_postponed', v_title, v_body);
        perform notif_fire_push(r.user_id, v_title, v_body);
      end loop;
    end if;
  exception when others then
    raise warning 'trg_notify_on_round_updated failed: %', sqlerrm;
  end;

  return new;
end;
$$;

drop trigger if exists notify_on_round_updated on events;
create trigger notify_on_round_updated
  after update on events
  for each row execute function trg_notify_on_round_updated();

-- 4. Confirmation-deadline reminder (distinct from the existing payment_reminder,
--    which only targets people already queued-and-unpaid) ------------------

alter table events add column if not exists confirm_reminder_sent_at timestamptz;

create or replace function check_payment_reminders()
returns void language plpgsql security definer set search_path = public as $$
declare
  ev record; member_row record; v_today date := timezone('America/Recife', now())::date;
  v_competencia date := date_trunc('month', timezone('America/Recife', now()))::date;
  v_due_date date; v_payment_date date; v_log_member uuid; v_title text; v_body text; r record;
begin
  for ev in select id, pelada_id, date, corte_pagamento from events where corte_pagamento is not null and reminder_sent_at is null and now() >= corte_pagamento - interval '5 hours' and now() < corte_pagamento loop
    select name into v_title from peladas where id = ev.pelada_id;
    v_body := v_title || ': rodada de ' || ev.date || ' — você tá na fila de espera e ainda não pagou. Pague logo pra não perder a vaga.';
    for r in select m.user_id from event_participants ep join members m on m.id = ep.member_id where ep.event_id = ev.id and ep.status = 'confirmou' and m.user_id is not null loop
      insert into notifications (user_id, pelada_id, event_id, type, title, body) values (r.user_id, ev.pelada_id, ev.id, 'payment_reminder', 'Corte de pagamento chegando', v_body);
      perform notif_fire_push(r.user_id, 'Corte de pagamento chegando', v_body);
    end loop;
    update events set reminder_sent_at = now() where id = ev.id;
  end loop;

  -- Confirmation-deadline reminder: everyone who has NOT confirmed at all yet
  -- (no 'confirmou'/'confirmado' row), nudged before corte_pagamento closes.
  for ev in select id, pelada_id, date, corte_pagamento from events where corte_pagamento is not null and confirm_reminder_sent_at is null and now() >= corte_pagamento - interval '24 hours' and now() < corte_pagamento loop
    select name into v_title from peladas where id = ev.pelada_id;
    v_body := v_title || ': rodada de ' || ev.date || ' fecha a confirmação em breve. Confirme sua presença antes do prazo.';
    for r in
      select m.user_id from members m
       where m.pelada_id = ev.pelada_id and m.user_id is not null
         and not exists (
           select 1 from event_participants ep
            where ep.event_id = ev.id and ep.member_id = m.id and ep.status in ('confirmou', 'confirmado')
         )
    loop
      insert into notifications (user_id, pelada_id, event_id, type, title, body) values (r.user_id, ev.pelada_id, ev.id, 'confirmation_deadline_reminder', 'Confirmação fecha em breve', v_body);
      perform notif_fire_push(r.user_id, 'Confirmação fecha em breve', v_body);
    end loop;
    update events set confirm_reminder_sent_at = now() where id = ev.id;
  end loop;

  for member_row in select m.id, m.user_id, p.id as pelada_id, p.name as pelada_name, p.mensalista_valor, p.mensalista_cobranca_dia, p.mensalista_vencimento_dia,
      exists (select 1 from mensalista_pagamentos mp where mp.member_id = m.id and mp.competencia = v_competencia and mp.pago_em is not null) as paid
      from members m join peladas p on p.id = m.pelada_id where m.tier = 'mensalista' and m.user_id is not null and p.mensalista_cobranca_dia is not null and p.mensalista_vencimento_dia is not null
  loop
    if member_row.paid then update members set inadimplente_bloqueado = false where id = member_row.id and inadimplente_bloqueado; continue; end if;
    v_payment_date := monthly_billing_date(v_today, member_row.mensalista_cobranca_dia);
    v_due_date := monthly_billing_date(v_today, member_row.mensalista_vencimento_dia);
    if v_today > v_due_date then
      update members set inadimplente_bloqueado = true where id = member_row.id and not inadimplente_bloqueado;
      v_log_member := null; insert into monthly_billing_notification_log (member_id, competencia, kind) values (member_row.id, v_competencia, 'overdue') on conflict do nothing returning member_id into v_log_member;
      if v_log_member is not null then v_title := 'Participação bloqueada por mensalidade'; v_body := member_row.pelada_name || ': a mensalidade venceu dia ' || to_char(v_due_date, 'DD/MM') || ' sem baixa. Se já pagou, envie o comprovante à diretoria para liberar sua participação.'; insert into notifications (user_id, pelada_id, type, title, body) values (member_row.user_id, member_row.pelada_id, 'monthly_payment_overdue', v_title, v_body); perform notif_fire_push(member_row.user_id, v_title, v_body); end if;
    elsif v_today >= v_payment_date then
      v_log_member := null; insert into monthly_billing_notification_log (member_id, competencia, kind) values (member_row.id, v_competencia, 'payment_open') on conflict do nothing returning member_id into v_log_member;
      if v_log_member is not null then v_title := 'Lembrete da mensalidade'; v_body := member_row.pelada_name || ': mensalidade de R$ ' || coalesce(to_char(member_row.mensalista_valor, 'FM999G999G990D00'), '—') || ' disponível. Pague até ' || to_char(v_due_date, 'DD/MM') || '. Já pagou? Envie o comprovante à diretoria para ela dar baixa.'; insert into notifications (user_id, pelada_id, type, title, body) values (member_row.user_id, member_row.pelada_id, 'monthly_payment_open', v_title, v_body); perform notif_fire_push(member_row.user_id, v_title, v_body); end if;
      if v_today >= v_due_date - 2 then
        v_log_member := null; insert into monthly_billing_notification_log (member_id, competencia, kind) values (member_row.id, v_competencia, 'due_reminder') on conflict do nothing returning member_id into v_log_member;
        if v_log_member is not null then v_title := case when v_today = v_due_date then 'Mensalidade vence hoje' else 'Mensalidade perto do vencimento' end; v_body := member_row.pelada_name || ': sua mensalidade vence em ' || to_char(v_due_date, 'DD/MM') || '. Pague e envie o comprovante à diretoria; a baixa não é automática.'; insert into notifications (user_id, pelada_id, type, title, body) values (member_row.user_id, member_row.pelada_id, 'monthly_due_reminder', v_title, v_body); perform notif_fire_push(member_row.user_id, v_title, v_body); end if;
      end if;
    end if;
  end loop;
end;
$$;

revoke all on function check_payment_reminders() from public;
revoke execute on function check_payment_reminders() from anon;
grant execute on function check_payment_reminders() to authenticated;

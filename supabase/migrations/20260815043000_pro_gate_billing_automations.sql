-- Gating do plano Pro no servidor — camada 2a: automações de cobrança.
--
-- Este é o bug relatado em 2026-08-14: o dono recebeu notificação de cobrança
-- de mensalidade e de "jogador bloqueado por não pagar" numa pelada SEM
-- assinatura, enquanto a interface daquela mesma pelada mostrava o paywall.
-- A causa é estrutural: o gate de Pro só existia no cliente, e estas funções
-- rodam no banco — por cron a cada 10 min e pelo próprio client a cada pull.
--
-- As três definições abaixo partem de 20260723140000_custom_billing_days.sql
-- (a última versão de cada uma) com uma única mudança de comportamento: pular
-- pelada free. Nada é apagado — configuração de cobrança continua salva e
-- volta a valer se a pelada assinar.
--
-- O que NÃO é gateado aqui, de propósito:
--   * o primeiro laço de check_payment_reminders (corte de pagamento do
--     diarista na fila) — é feature FREE;
--   * o ramo de fila de mensalista de set_my_status — pelada free que já
--     estava com `mensalista_mode` ligado continua funcionando (decisão de
--     congelamento do dono; ver 20260815045000).

create or replace function sync_monthly_delinquency(p_member_id uuid)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_pelada_id uuid; v_due_day int; v_today date := timezone('America/Recife', now())::date;
  v_competencia date := date_trunc('month', timezone('America/Recife', now()))::date; v_paid boolean;
begin
  select pelada_id into v_pelada_id from members where id = p_member_id;
  select mensalista_vencimento_dia into v_due_day from peladas where id = v_pelada_id;
  if v_pelada_id is null or v_due_day is null then return; end if;
  -- Pelada free não tem cobrança automática: nunca marca nem desmarca
  -- inadimplência. O estado herdado de antes deste gate é limpo por
  -- 20260815046000.
  if not is_pelada_pro(v_pelada_id) then return; end if;
  select exists (select 1 from mensalista_pagamentos where member_id = p_member_id and competencia = v_competencia and pago_em is not null) into v_paid;
  update members set inadimplente_bloqueado = v_today > monthly_billing_date(v_today, v_due_day) and not v_paid where id = p_member_id;
end;
$$;

create or replace function set_my_status(p_event_id uuid, p_status text)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_member uuid; v_pelada_id uuid; v_tier text; v_mode boolean; v_mens_limit int; v_taken int;
  v_next_member uuid; v_manual_blocked boolean; v_due_day int;
  v_today date := timezone('America/Recife', now())::date;
  v_competencia date := date_trunc('month', timezone('America/Recife', now()))::date; v_paid boolean;
begin
  if p_status not in ('confirmou','desistiu') then raise exception 'status inválido'; end if;
  select e.pelada_id into v_pelada_id from events e where e.id = p_event_id;
  if v_pelada_id is null then raise exception 'rodada não encontrada'; end if;
  select m.id, m.tier, m.bloqueado into v_member, v_tier, v_manual_blocked from members m where m.pelada_id = v_pelada_id and m.user_id = auth.uid();
  if v_member is null then raise exception 'não é membro desta pelada'; end if;
  if v_manual_blocked then raise exception 'sua participação nesta pelada está bloqueada'; end if;
  select mensalista_mode, mensalista_limit, mensalista_vencimento_dia into v_mode, v_mens_limit, v_due_day from peladas where id = v_pelada_id;
  -- Bloqueio por mensalidade vencida é Pro. Em pelada free ninguém é impedido
  -- de confirmar por causa de cobrança — o bloqueio manual da diretoria
  -- (m.bloqueado, checado acima) continua valendo pra todo mundo.
  if v_mode and v_tier = 'mensalista' and v_due_day is not null and is_pelada_pro(v_pelada_id) then
    select exists (select 1 from mensalista_pagamentos where member_id = v_member and competencia = v_competencia and pago_em is not null) into v_paid;
    if v_today > monthly_billing_date(v_today, v_due_day) and not v_paid then
      update members set inadimplente_bloqueado = true where id = v_member;
      raise exception 'mensalidade vencida sem baixa da diretoria; envie o comprovante e aguarde a confirmação';
    end if;
    update members set inadimplente_bloqueado = false where id = v_member and inadimplente_bloqueado;
  end if;
  if v_mode and v_tier = 'mensalista' then
    if p_status = 'desistiu' then
      insert into event_participants (event_id, member_id, status, confirmou_em, pagou_em) values (p_event_id, v_member, 'desistiu', null, null)
      on conflict (event_id, member_id) do update set status = 'desistiu', confirmou_em = null, pagou_em = null;
      select ep.member_id into v_next_member from event_participants ep join members m on m.id = ep.member_id
       where ep.event_id = p_event_id and m.tier = 'mensalista' and ep.status = 'confirmou' and not m.bloqueado and not m.inadimplente_bloqueado order by ep.confirmou_em asc limit 1;
      if v_next_member is not null then update event_participants set status = 'confirmado', pagou_em = coalesce(pagou_em, now()) where event_id = p_event_id and member_id = v_next_member; end if;
      return;
    end if;
    select count(*) into v_taken from event_participants ep join members m on m.id = ep.member_id
     where ep.event_id = p_event_id and m.tier = 'mensalista' and ep.status = 'confirmado' and not m.bloqueado and not m.inadimplente_bloqueado;
    insert into event_participants (event_id, member_id, status, confirmou_em, pagou_em)
    values (p_event_id, v_member, case when v_mens_limit is not null and v_taken < v_mens_limit then 'confirmado' else 'confirmou' end, now(), case when v_mens_limit is not null and v_taken < v_mens_limit then now() else null end)
    on conflict (event_id, member_id) do update set status = excluded.status, confirmou_em = coalesce(event_participants.confirmou_em, now()), pagou_em = excluded.pagou_em;
    return;
  end if;
  insert into event_participants (event_id, member_id, status, confirmou_em) values (p_event_id, v_member, p_status, case when p_status = 'confirmou' then now() else null end)
  on conflict (event_id, member_id) do update set status = excluded.status, confirmou_em = case when p_status = 'confirmou' and event_participants.confirmou_em is null then now() when p_status = 'desistiu' then null else event_participants.confirmou_em end;
end;
$$;

create or replace function check_payment_reminders()
returns void language plpgsql security definer set search_path = public as $$
declare
  ev record; member_row record; v_today date := timezone('America/Recife', now())::date;
  v_competencia date := date_trunc('month', timezone('America/Recife', now()))::date;
  v_due_date date; v_payment_date date; v_log_member uuid; v_title text; v_body text; r record;
begin
  -- FREE: corte de pagamento do diarista que está na fila de espera. Nada
  -- aqui depende de assinatura.
  for ev in select id, pelada_id, date, corte_pagamento from events where corte_pagamento is not null and reminder_sent_at is null and now() >= corte_pagamento - interval '5 hours' and now() < corte_pagamento loop
    select name into v_title from peladas where id = ev.pelada_id;
    v_body := v_title || ': rodada de ' || ev.date || ' — você tá na fila de espera e ainda não pagou. Pague logo pra não perder a vaga.';
    for r in select m.user_id from event_participants ep join members m on m.id = ep.member_id where ep.event_id = ev.id and ep.status = 'confirmou' and m.user_id is not null loop
      insert into notifications (user_id, pelada_id, event_id, type, title, body) values (r.user_id, ev.pelada_id, ev.id, 'payment_reminder', 'Corte de pagamento chegando', v_body);
      perform notif_fire_push(r.user_id, 'Corte de pagamento chegando', v_body);
    end loop;
    update events set reminder_sent_at = now() where id = ev.id;
  end loop;
  -- PRO: mensalidade (lembrete de abertura, aviso de vencimento e bloqueio
  -- por atraso). O `is_pelada_pro(p.id)` no filtro é o que impede a rajada de
  -- notificação de cobrança em pelada sem assinatura.
  for member_row in select m.id, m.user_id, p.id as pelada_id, p.name as pelada_name, p.mensalista_valor, p.mensalista_cobranca_dia, p.mensalista_vencimento_dia,
      exists (select 1 from mensalista_pagamentos mp where mp.member_id = m.id and mp.competencia = v_competencia and mp.pago_em is not null) as paid
      from members m join peladas p on p.id = m.pelada_id where m.tier = 'mensalista' and m.user_id is not null and p.mensalista_cobranca_dia is not null and p.mensalista_vencimento_dia is not null
        and is_pelada_pro(p.id)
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

revoke all on function sync_monthly_delinquency(uuid) from public;
revoke all on function set_my_status(uuid, text) from public;
revoke all on function check_payment_reminders() from public;
revoke execute on function set_my_status(uuid, text) from anon;
revoke execute on function check_payment_reminders() from anon;
grant execute on function set_my_status(uuid, text) to authenticated;
grant execute on function check_payment_reminders() to authenticated;

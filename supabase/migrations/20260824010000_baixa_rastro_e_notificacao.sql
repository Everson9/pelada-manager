-- Baixa de pagamento: quem é avisado e quem deu a baixa.
--
-- Pedido do dono durante o UAT de 2026-08-22. Hoje o gatilho avisa só quem
-- pagou, e o banco não guarda quem deu a baixa — então não há como responder
-- "quem marcou isso?" nem pela tela nem por consulta.
--
-- Ver `.specs/features/financeiro-baixa-notificacao/spec.md`.

-- ---------------------------------------------------------------------------
-- FBN-05 — o rastro precisa existir no banco.
--
-- **Nasce nullable, e isso não é preguiça.** As linhas históricas não têm autor
-- e inventar um seria pior que admitir a ausência. E há um precedente caro
-- nesta base: `diarista_pagamentos.member_id` era `not null` com
-- `on delete set null`, combinação que **aborta a transação inteira** quando o
-- alvo some — foi o que quebrou a baixa de convidado em 2026-08-21. Mesma
-- armadilha, mesma decisão: nullable.
alter table mensalista_pagamentos
  add column if not exists baixa_por uuid references auth.users(id) on delete set null;
alter table diarista_pagamentos
  add column if not exists baixa_por uuid references auth.users(id) on delete set null;

-- Tipo novo de notificação: a baixa vista pelo lado da diretoria.
alter table notifications drop constraint if exists notifications_type_check;
alter table notifications add constraint notifications_type_check check (
  type in (
    'confirmation', 'round_opened', 'round_cancelled', 'payment_reminder',
    'monthly_payment_open', 'monthly_due_reminder', 'monthly_payment_overdue',
    'round_finished', 'round_postponed', 'round_local_changed',
    'confirmation_deadline_reminder', 'arrival', 'payment_confirmed',
    'round_started', 'mural_post', 'birthday', 'mercado_results',
    'stat_contestation', 'payment_charge',
    'tribunal_review', 'tribunal_pending_contestations',
    -- FBN-01
    'payment_registered'
  )
);

-- ---------------------------------------------------------------------------
-- Quem manda na pelada: dono + diretoria, sem repetir.
--
-- `is_pelada_organizer` responde "esse é organizador?", que não serve pra
-- avisar todo mundo. `notif_recipients` vai longe demais — manda pro grupo
-- inteiro. Faltava exatamente esta lista.
create or replace function pelada_organizer_user_ids(p_pelada_id uuid)
returns table (user_id uuid)
language sql
stable
security definer
set search_path = public
as $$
  select p.owner_id from peladas p where p.id = p_pelada_id and p.owner_id is not null
  union
  select o.user_id from pelada_organizers o where o.pelada_id = p_pelada_id;
$$;

revoke all on function pelada_organizer_user_ids(uuid) from public;
grant execute on function pelada_organizer_user_ids(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- FBN-01 / FBN-02 — mensalidade.
create or replace function trg_notify_mensalista_payment_confirmed()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_user_id uuid;
  v_pelada_id uuid;
  v_pelada_name text;
  v_valor numeric;
  v_pagador text;
  v_autor text;
  v_autor_id uuid;
  v_title text;
  v_body text;
  r record;
begin
  if new.pago_em is null or (tg_op = 'UPDATE' and old.pago_em is not null) then
    return new;
  end if;

  select m.user_id, m.pelada_id, m.name, p.name, p.mensalista_valor
    into v_user_id, v_pelada_id, v_pagador, v_pelada_name, v_valor
    from members m join peladas p on p.id = m.pelada_id where m.id = new.member_id;
  if v_pelada_id is null then return new; end if;

  -- Quem deu a baixa: a coluna nova, com `auth.uid()` como rede quando o
  -- cliente ainda não a preenche (o gatilho entra em produção antes do app).
  v_autor_id := coalesce(new.baixa_por, auth.uid());
  select m.name into v_autor
    from members m where m.pelada_id = v_pelada_id and m.user_id = v_autor_id;

  -- FBN-02: o pagador continua avisado, agora sabendo por quem.
  if v_user_id is not null then
    v_title := 'Mensalidade confirmada';
    v_body := v_pelada_name || ': baixa dada na mensalidade de ' || to_char(new.competencia, 'MM/YYYY')
      || ' (+R$ ' || coalesce(to_char(v_valor, 'FM999G999G990D00'), '—') || ')'
      || coalesce(' — por ' || v_autor, '') || '.';
    insert into notifications (user_id, pelada_id, type, title, body)
      values (v_user_id, v_pelada_id, 'payment_confirmed', v_title, v_body);
    perform notif_fire_push(v_user_id, v_title, v_body);
  end if;

  -- FBN-01: a diretoria fica sabendo de cada baixa. Quem executou não é
  -- avisado — mesmo princípio do gatilho de chegada, que não avisa quem clicou.
  v_title := 'Baixa registrada';
  v_body := v_pelada_name || ': ' || coalesce(v_pagador, 'um mensalista')
    || ' teve baixa na mensalidade de ' || to_char(new.competencia, 'MM/YYYY')
    || ' (R$ ' || coalesce(to_char(v_valor, 'FM999G999G990D00'), '—') || ')'
    || coalesce(' — dada por ' || v_autor, '') || '.';
  for r in select * from pelada_organizer_user_ids(v_pelada_id) loop
    if v_autor_id is not null and r.user_id = v_autor_id then continue; end if;
    -- O pagador pode ser da diretoria: não avisar duas vezes a mesma pessoa.
    if v_user_id is not null and r.user_id = v_user_id then continue; end if;
    insert into notifications (user_id, pelada_id, type, title, body)
      values (r.user_id, v_pelada_id, 'payment_registered', v_title, v_body);
    perform notif_fire_push(r.user_id, v_title, v_body);
  end loop;

  return new;
end;
$$;

-- ---------------------------------------------------------------------------
-- FBN-03 — diária. Mesma regra, mas a diária é POR RODADA: a mensagem cita a
-- data do jogo, não a competência.
create or replace function trg_notify_diarista_payment_confirmed()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_user_id uuid;
  v_pelada_name text;
  v_pagador text;
  v_autor text;
  v_autor_id uuid;
  v_data text;
  v_title text;
  v_body text;
  r record;
begin
  if new.pago_em is null or (tg_op = 'UPDATE' and old.pago_em is not null) then
    return new;
  end if;

  select p.name into v_pelada_name from peladas p where p.id = new.pelada_id;
  -- `member_id` é nullable de propósito (convidado apagado pelo gatilho de
  -- baixa mantém o pagamento e perde o vínculo), então nada aqui pode assumir
  -- que ele existe.
  select m.user_id, m.name into v_user_id, v_pagador
    from members m where m.id = new.member_id;
  select e.date into v_data from events e where e.id = new.event_id;

  v_autor_id := coalesce(new.baixa_por, auth.uid());
  select m.name into v_autor
    from members m where m.pelada_id = new.pelada_id and m.user_id = v_autor_id;

  if v_user_id is not null then
    v_title := 'Diária confirmada';
    v_body := v_pelada_name || ': baixa dada na diária'
      || coalesce(' de ' || v_data, ' desta rodada')
      || ' (+R$ ' || coalesce(to_char(new.valor, 'FM999G999G990D00'), '—') || ')'
      || coalesce(' — por ' || v_autor, '') || '.';
    insert into notifications (user_id, pelada_id, event_id, type, title, body)
      values (v_user_id, new.pelada_id, new.event_id, 'payment_confirmed', v_title, v_body);
    perform notif_fire_push(v_user_id, v_title, v_body);
  end if;

  v_title := 'Baixa registrada';
  v_body := v_pelada_name || ': ' || coalesce(v_pagador, 'um jogador')
    || ' teve baixa na diária' || coalesce(' de ' || v_data, ' desta rodada')
    || ' (R$ ' || coalesce(to_char(new.valor, 'FM999G999G990D00'), '—') || ')'
    || coalesce(' — dada por ' || v_autor, '') || '.';
  for r in select * from pelada_organizer_user_ids(new.pelada_id) loop
    if v_autor_id is not null and r.user_id = v_autor_id then continue; end if;
    if v_user_id is not null and r.user_id = v_user_id then continue; end if;
    insert into notifications (user_id, pelada_id, event_id, type, title, body)
      values (r.user_id, new.pelada_id, new.event_id, 'payment_registered', v_title, v_body);
    perform notif_fire_push(r.user_id, v_title, v_body);
  end loop;

  return new;
end;
$$;

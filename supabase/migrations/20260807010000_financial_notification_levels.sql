-- Financial notifications have three audiences:
-- 1. the player (their own billing status), 2. owner/diretoria (actionable
-- billing queue), and 3. the whole pelada when a baixa is confirmed.

create or replace function notif_organizer_recipients(p_pelada_id uuid)
returns table(user_id uuid)
language sql
stable
security definer
set search_path = public
as $$
  select owner_id from peladas where id = p_pelada_id and owner_id is not null
  union
  select user_id from pelada_organizers where pelada_id = p_pelada_id;
$$;

-- Existing monthly reminders are deliberately private for players. Copy a
-- concise, actionable version to management, without exposing the amount to
-- the rest of the group. pg_trigger_depth prevents copies from looping.
create or replace function trg_route_monthly_billing_to_management()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_member_name text;
  v_title text;
  v_body text;
  r record;
begin
  if pg_trigger_depth() > 1
     or new.type not in ('monthly_payment_open', 'monthly_due_reminder', 'monthly_payment_overdue') then
    return new;
  end if;

  select coalesce(nullif(pf.apelido, ''), m.name, 'Jogador')
    into v_member_name
    from members m
    left join profiles pf on pf.id = m.user_id
   where m.pelada_id = new.pelada_id and m.user_id = new.user_id
   limit 1;
  if v_member_name is null then return new; end if;

  if new.type = 'monthly_payment_open' then
    v_title := 'Mensalidade em aberto';
    v_body := v_member_name || ' recebeu o aviso de cobrança. Aguarde o comprovante para dar baixa.';
  elsif new.type = 'monthly_due_reminder' then
    v_title := 'Mensalidade perto do vencimento';
    v_body := v_member_name || ' recebeu o lembrete de vencimento. Acompanhe o comprovante para dar baixa.';
  else
    v_title := 'Mensalidade em atraso';
    v_body := v_member_name || ' está bloqueado por mensalidade sem baixa. Confira o comprovante para liberar a participação.';
  end if;

  for r in select user_id from notif_organizer_recipients(new.pelada_id) where user_id <> new.user_id loop
    insert into notifications (user_id, pelada_id, type, title, body)
    values (r.user_id, new.pelada_id, new.type, v_title, v_body);
    perform notif_fire_push(r.user_id, v_title, v_body);
  end loop;
  return new;
end;
$$;

drop trigger if exists route_monthly_billing_to_management on notifications;
create trigger route_monthly_billing_to_management
after insert on notifications
for each row execute function trg_route_monthly_billing_to_management();

-- The player gets a detailed private receipt; everyone else in the pelada
-- receives a transparent group update without payment value or method.
create or replace function trg_notify_mensalista_payment_confirmed()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_user_id uuid;
  v_pelada_id uuid;
  v_pelada_name text;
  v_member_name text;
  v_valor numeric;
  v_title text;
  v_body text;
  r record;
begin
  if new.pago_em is null or (tg_op = 'UPDATE' and old.pago_em is not null) then return new; end if;
  select m.user_id, m.pelada_id, p.name, coalesce(nullif(pr.apelido, ''), m.name), p.mensalista_valor
    into v_user_id, v_pelada_id, v_pelada_name, v_member_name, v_valor
    from members m join peladas p on p.id = m.pelada_id left join profiles pr on pr.id = m.user_id
   where m.id = new.member_id;
  if v_user_id is null then return new; end if;

  v_title := 'Mensalidade confirmada';
  v_body := v_pelada_name || ': baixa dada na mensalidade de ' || to_char(new.competencia, 'MM/YYYY')
    || ' (+R$ ' || coalesce(to_char(v_valor, 'FM999G999G990D00'), '—') || ').';
  insert into notifications (user_id, pelada_id, type, title, body)
  values (v_user_id, v_pelada_id, 'payment_confirmed', v_title, v_body);
  perform notif_fire_push(v_user_id, v_title, v_body);

  v_title := 'Baixa de mensalidade confirmada';
  v_body := v_pelada_name || ': ' || coalesce(v_member_name, 'um jogador') || ' está em dia.';
  for r in select * from notif_recipients(v_pelada_id, coalesce(auth.uid(), '00000000-0000-0000-0000-000000000000'::uuid)) loop
    if r.user_id <> v_user_id then
      insert into notifications (user_id, pelada_id, type, title, body)
      values (r.user_id, v_pelada_id, 'payment_confirmed', v_title, v_body);
      perform notif_fire_push(r.user_id, v_title, v_body);
    end if;
  end loop;
  return new;
end;
$$;

create or replace function trg_notify_diarista_payment_confirmed()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_user_id uuid;
  v_pelada_name text;
  v_member_name text;
  v_title text;
  v_body text;
  r record;
begin
  if new.pago_em is null or (tg_op = 'UPDATE' and old.pago_em is not null) then return new; end if;
  select m.user_id, p.name, coalesce(nullif(pr.apelido, ''), m.name)
    into v_user_id, v_pelada_name, v_member_name
    from members m join peladas p on p.id = m.pelada_id left join profiles pr on pr.id = m.user_id
   where m.id = new.member_id;
  if v_user_id is null then return new; end if;

  v_title := 'Diária confirmada';
  v_body := v_pelada_name || ': baixa dada na diária desta rodada (+R$ '
    || coalesce(to_char(new.valor, 'FM999G999G990D00'), '—') || ').';
  insert into notifications (user_id, pelada_id, event_id, type, title, body)
  values (v_user_id, new.pelada_id, new.event_id, 'payment_confirmed', v_title, v_body);
  perform notif_fire_push(v_user_id, v_title, v_body);

  v_title := 'Baixa de diária confirmada';
  v_body := v_pelada_name || ': ' || coalesce(v_member_name, 'um jogador') || ' está confirmado para esta rodada.';
  for r in select * from notif_recipients(new.pelada_id, coalesce(auth.uid(), '00000000-0000-0000-0000-000000000000'::uuid)) loop
    if r.user_id <> v_user_id then
      insert into notifications (user_id, pelada_id, event_id, type, title, body)
      values (r.user_id, new.pelada_id, new.event_id, 'payment_confirmed', v_title, v_body);
      perform notif_fire_push(r.user_id, v_title, v_body);
    end if;
  end loop;
  return new;
end;
$$;

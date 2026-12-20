-- Notification copy was too generic to be useful in a shared feed: every
-- confirmation notif said "Nova confirmação" regardless of whether the
-- member actually got a slot (confirmado) or just joined the wait list
-- (confirmou), and NONE of the 4 types named the pelada — a real problem
-- since a member can belong to several peladas and the feed is shared
-- across all of them. Rewriting all 4 trigger functions to say what
-- actually happened, to which pelada.

create or replace function trg_notify_on_confirmation()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_pelada_id uuid;
  v_pelada_name text;
  v_actor_user_id uuid;
  v_actor_name text;
  v_confirmed_count int;
  v_waiting_count int;
  v_capacidade int;
  v_title text;
  v_body text;
  r record;
begin
  if tg_op = 'UPDATE' and old.status is not distinct from new.status then
    return new;
  end if;
  if new.status not in ('confirmou', 'confirmado') then
    return new;
  end if;

  begin
    select e.pelada_id, e.capacidade into v_pelada_id, v_capacidade
    from events e where e.id = new.event_id;
    if v_pelada_id is null then return new; end if;

    select name into v_pelada_name from peladas where id = v_pelada_id;

    select m.user_id, m.name into v_actor_user_id, v_actor_name
    from members m where m.id = new.member_id;
    if v_actor_user_id is null then return new; end if;

    select
      count(*) filter (where status = 'confirmado'),
      count(*) filter (where status = 'confirmou')
      into v_confirmed_count, v_waiting_count
    from event_participants
    where event_id = new.event_id;

    v_title := case when new.status = 'confirmado' then 'Vaga confirmada' else 'Fila de espera' end;

    for r in select * from notif_recipients(v_pelada_id, v_actor_user_id) loop
      v_body := case
        when new.status = 'confirmado' and r.is_organizer and v_capacidade is not null then
          v_pelada_name || ': ' || v_actor_name || ' garantiu a vaga — ' || v_confirmed_count || '/' || v_capacidade || ' preenchidas'
        when new.status = 'confirmado' and r.is_organizer then
          v_pelada_name || ': ' || v_actor_name || ' garantiu a vaga — ' || v_confirmed_count || ' confirmado(s)'
        when new.status = 'confirmado' then
          v_pelada_name || ': ' || v_actor_name || ' garantiu a vaga pra pelada'
        when r.is_organizer then
          v_pelada_name || ': ' || v_actor_name || ' entrou na fila de espera (' || v_waiting_count || ' aguardando)'
        else
          v_pelada_name || ': ' || v_actor_name || ' entrou na fila de espera'
      end;

      insert into notifications (user_id, pelada_id, event_id, type, title, body)
      values (r.user_id, v_pelada_id, new.event_id, 'confirmation', v_title, v_body);

      perform notif_fire_push(r.user_id, v_title, v_body);
    end loop;
  exception when others then
    raise warning 'trg_notify_on_confirmation failed: %', sqlerrm;
  end;

  return new;
end;
$$;

create or replace function trg_notify_on_round_opened()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_opener_user_id uuid;
  v_pelada_name text;
  v_title text;
  v_body text;
  r record;
begin
  if tg_op = 'UPDATE' and (old.status is not distinct from 'aberta' or new.status is distinct from 'aberta') then
    return new;
  end if;
  if tg_op = 'INSERT' and new.status is distinct from 'aberta' then
    return new;
  end if;

  begin
    v_opener_user_id := auth.uid();
    select name into v_pelada_name from peladas where id = new.pelada_id;
    v_title := 'Pelada aberta';
    v_body := v_pelada_name || ': marcada pra ' || new.date
      || case when new.local is not null and new.local <> '' then ' em ' || new.local else '' end
      || case when new.hora is not null and new.hora <> '' then ' às ' || new.hora else '' end
      || '. Confirme sua presença!';

    for r in select * from notif_recipients(new.pelada_id, coalesce(v_opener_user_id, '00000000-0000-0000-0000-000000000000'::uuid)) loop
      insert into notifications (user_id, pelada_id, event_id, type, title, body)
      values (r.user_id, new.pelada_id, new.id, 'round_opened', v_title, v_body);

      perform notif_fire_push(r.user_id, v_title, v_body);
    end loop;
  exception when others then
    raise warning 'trg_notify_on_round_opened failed: %', sqlerrm;
  end;

  return new;
end;
$$;

create or replace function trg_notify_on_round_cancelled()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor_user_id uuid;
  v_pelada_name text;
  v_title text;
  v_body text;
  r record;
begin
  if old.status is distinct from 'aberta' or new.status is distinct from 'rascunho' then
    return new;
  end if;

  begin
    v_actor_user_id := auth.uid();
    select name into v_pelada_name from peladas where id = new.pelada_id;
    v_title := 'Pelada cancelada';
    v_body := v_pelada_name || ': a rodada marcada pra ' || new.date || ' foi cancelada pela diretoria.';

    for r in select * from notif_recipients(new.pelada_id, coalesce(v_actor_user_id, '00000000-0000-0000-0000-000000000000'::uuid)) loop
      insert into notifications (user_id, pelada_id, event_id, type, title, body)
      values (r.user_id, new.pelada_id, new.id, 'round_cancelled', v_title, v_body);

      perform notif_fire_push(r.user_id, v_title, v_body);
    end loop;
  exception when others then
    raise warning 'trg_notify_on_round_cancelled failed: %', sqlerrm;
  end;

  return new;
end;
$$;

create or replace function check_payment_reminders()
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  ev record;
  v_pelada_name text;
  v_title text;
  v_body text;
  r record;
begin
  for ev in
    select id, pelada_id, date, corte_pagamento
    from events
    where corte_pagamento is not null
      and reminder_sent_at is null
      and now() >= corte_pagamento - interval '5 hours'
      and now() < corte_pagamento
  loop
    begin
      select name into v_pelada_name from peladas where id = ev.pelada_id;
      v_title := 'Corte de pagamento chegando';
      v_body := v_pelada_name || ': rodada de ' || ev.date || ' — você tá na fila de espera e ainda não pagou. Pague logo pra não perder a vaga.';

      for r in
        select m.user_id
        from event_participants ep
        join members m on m.id = ep.member_id
        where ep.event_id = ev.id
          and ep.status = 'confirmou'
          and m.user_id is not null
      loop
        insert into notifications (user_id, pelada_id, event_id, type, title, body)
        values (r.user_id, ev.pelada_id, ev.id, 'payment_reminder', v_title, v_body);

        perform notif_fire_push(r.user_id, v_title, v_body);
      end loop;

      update events set reminder_sent_at = now() where id = ev.id;
    exception when others then
      raise warning 'check_payment_reminders failed for event %: %', ev.id, sqlerrm;
    end;
  end loop;
end;
$$;

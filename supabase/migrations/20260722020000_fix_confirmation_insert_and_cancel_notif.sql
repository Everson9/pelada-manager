-- Two fixes/additions found live-testing M2.6b:
--
-- 1. trg_notify_on_confirmation only ran AFTER UPDATE, but set_my_status /
--    set_participant_status do `INSERT ... ON CONFLICT DO UPDATE` — a
--    member's FIRST-ever status change on an event (no prior
--    event_participants row) reaches Postgres as a genuine INSERT, which
--    never fired the trigger. Same class of bug as the round_opened fix in
--    20260722000000. Confirmed live: zero 'confirmation' rows ever existed
--    in `notifications` despite live confirms.
-- 2. New notification: "pelada cancelada" (CANCEL_OPEN_PELADA reducer case
--    sets events.status back to 'rascunho') — requested by the user, wasn't
--    in the original P1 scope.

alter table notifications drop constraint if exists notifications_type_check;
alter table notifications add constraint notifications_type_check
  check (type in ('confirmation', 'round_opened', 'round_cancelled', 'payment_reminder'));

create or replace function trg_notify_on_confirmation()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_pelada_id uuid;
  v_actor_user_id uuid;
  v_actor_name text;
  v_confirmed_count int;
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

    select m.user_id, m.name into v_actor_user_id, v_actor_name
    from members m where m.id = new.member_id;
    if v_actor_user_id is null then return new; end if;

    select count(*) into v_confirmed_count
    from event_participants
    where event_id = new.event_id and status in ('confirmou', 'confirmado');

    v_title := 'Nova confirmação';

    for r in select * from notif_recipients(v_pelada_id, v_actor_user_id) loop
      v_body := case
        when r.is_organizer and v_capacidade is not null then
          v_actor_name || ' confirmou — ' || v_confirmed_count || '/' || v_capacidade || ' vagas'
        when r.is_organizer then
          v_actor_name || ' confirmou — ' || v_confirmed_count || ' confirmado(s)'
        else
          v_actor_name || ' confirmou presença'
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

drop trigger if exists notify_on_confirmation on event_participants;
create trigger notify_on_confirmation
  after insert or update on event_participants
  for each row execute function trg_notify_on_confirmation();

create or replace function trg_notify_on_round_cancelled()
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
  if old.status is distinct from 'aberta' or new.status is distinct from 'rascunho' then
    return new;
  end if;

  begin
    v_actor_user_id := auth.uid();
    v_title := 'Pelada cancelada';
    v_body := 'A diretoria cancelou a pelada marcada desta semana.';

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

drop trigger if exists notify_on_round_cancelled on events;
create trigger notify_on_round_cancelled
  after update on events
  for each row execute function trg_notify_on_round_cancelled();

-- Notifies everyone in the pelada when someone is marked "chegou" at
-- check-in (event_participants.presente flips false/null -> true). Fires on
-- the same UPDATE that togglePresente's direct targeted write performs
-- (AppStateContext.tsx), same trigger pattern as round_opened/round_finished.
alter table notifications drop constraint if exists notifications_type_check;
alter table notifications add constraint notifications_type_check check (
  type in (
    'confirmation', 'round_opened', 'round_cancelled', 'payment_reminder',
    'monthly_payment_open', 'monthly_due_reminder', 'monthly_payment_overdue',
    'round_finished', 'round_postponed', 'round_local_changed',
    'confirmation_deadline_reminder', 'arrival'
  )
);

create or replace function trg_notify_on_arrival()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_pelada_id uuid;
  v_actor_user_id uuid;
  v_member_name text;
  v_title text;
  v_body text;
  r record;
begin
  if new.presente is distinct from true or old.presente is true then
    return new;
  end if;

  begin
    select e.pelada_id into v_pelada_id from events e where e.id = new.event_id;
    if v_pelada_id is null then return new; end if;

    select name into v_member_name from members where id = new.member_id;
    if v_member_name is null then return new; end if;

    v_actor_user_id := coalesce(auth.uid(), '00000000-0000-0000-0000-000000000000'::uuid);
    v_title := 'Chegou no jogo';
    v_body := v_member_name || ' chegou e fez check-in.';

    for r in select * from notif_recipients(v_pelada_id, v_actor_user_id) loop
      insert into notifications (user_id, pelada_id, event_id, type, title, body)
      values (r.user_id, v_pelada_id, new.event_id, 'arrival', v_title, v_body);
      perform notif_fire_push(r.user_id, v_title, v_body);
    end loop;
  exception when others then
    raise warning 'trg_notify_on_arrival failed: %', sqlerrm;
  end;

  return new;
end;
$$;

drop trigger if exists notify_on_arrival on event_participants;
create trigger notify_on_arrival
  after update on event_participants
  for each row execute function trg_notify_on_arrival();

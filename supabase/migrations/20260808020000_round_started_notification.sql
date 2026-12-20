-- Notifies everyone when a round starts (events.status -> 'em_jogo').
-- startMatchDay() is 100% client-side (dispatch only, no RPC) — the status
-- change reaches the DB later via the regular pushState upsert, same as
-- any other event field. A plain AFTER UPDATE trigger on `events` still
-- fires correctly regardless of how the write got there, same pattern as
-- notify_on_arrival (event_participants) — no client change needed at all.
alter table notifications drop constraint if exists notifications_type_check;
alter table notifications add constraint notifications_type_check check (
  type in (
    'confirmation', 'round_opened', 'round_cancelled', 'payment_reminder',
    'monthly_payment_open', 'monthly_due_reminder', 'monthly_payment_overdue',
    'round_finished', 'round_postponed', 'round_local_changed',
    'confirmation_deadline_reminder', 'arrival', 'payment_confirmed',
    'round_started'
  )
);

create or replace function trg_notify_on_round_started()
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
  if new.status is distinct from 'em_jogo' or old.status is not distinct from 'em_jogo' then
    return new;
  end if;

  begin
    v_actor_user_id := coalesce(auth.uid(), '00000000-0000-0000-0000-000000000000'::uuid);
    v_title := 'Pelada começou';
    v_body := 'O dia de jogo começou — faça o check-in quando chegar.';

    for r in select * from notif_recipients(new.pelada_id, v_actor_user_id) loop
      insert into notifications (user_id, pelada_id, event_id, type, title, body)
      values (r.user_id, new.pelada_id, new.id, 'round_started', v_title, v_body);
      perform notif_fire_push(r.user_id, v_title, v_body);
    end loop;
  exception when others then
    raise warning 'trg_notify_on_round_started failed: %', sqlerrm;
  end;

  return new;
end;
$$;

drop trigger if exists notify_on_round_started on events;
create trigger notify_on_round_started
  after update on events
  for each row execute function trg_notify_on_round_started();

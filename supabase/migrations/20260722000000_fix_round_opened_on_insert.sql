-- Fix: "pelada aberta" notification never fired for the common case of
-- opening a fresh week's round after the previous one was finalizada.
-- OPEN_PELADA creates a brand-new `events` row with status='aberta' directly
-- (see reducer.ts's OPEN_PELADA case) whenever no draft/open round already
-- exists, which reaches the DB as an INSERT via pushState's upsert — but
-- trg_notify_on_round_opened only ran on AFTER UPDATE, so it silently never
-- fired for that path. Reproduced live: opening "pelada sabugozos" created a
-- new event id, zero rows appeared in `notifications`.

create or replace function trg_notify_on_round_opened()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_opener_user_id uuid;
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
    -- Best-effort actor attribution: whichever organizer's session performed
    -- this write. If unavailable (e.g. no session context), still notify
    -- everyone rather than skip the trigger.
    v_opener_user_id := auth.uid();
    v_title := 'Pelada aberta';
    v_body := 'A diretoria abriu a pelada — confirme sua presença.';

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

drop trigger if exists notify_on_round_opened on events;
create trigger notify_on_round_opened
  after insert or update on events
  for each row execute function trg_notify_on_round_opened();

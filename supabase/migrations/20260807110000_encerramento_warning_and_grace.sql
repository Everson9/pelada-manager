-- Feedback from live testing: encerramento automático closing the instant
-- hora_fim passes, with zero warning, felt unsafe — a pelada genuinely
-- still rolling (started late, running over) would get archived mid-game
-- with nobody able to react. Three changes:
--
-- 1. A warning notification to organizer/dono 15min before hora_fim, so
--    there's a chance to extend before anything happens.
-- 2. auto_close_peladas() now waits a grace period (20min) past hora_fim
--    before archiving — the client-side prompt (matchday.tsx) gives the
--    organizer a "Finalizar agora" / "+15min" choice during that window.
--    If nobody's looking (app closed), the grace period still closes it —
--    doesn't defeat the point of "automatic".
-- 3. Changing hora_fim (manual edit, or the "+15min" extend) resets the
--    warning flag, so a newly-extended deadline gets its own warning.

alter table events add column if not exists encerramento_warning_sent_at timestamptz;

create or replace function trg_reset_encerramento_warning()
returns trigger
language plpgsql
as $$
begin
  if new.hora_fim is distinct from old.hora_fim then
    new.encerramento_warning_sent_at := null;
  end if;
  return new;
end;
$$;

drop trigger if exists reset_encerramento_warning on events;
create trigger reset_encerramento_warning
  before update on events
  for each row execute function trg_reset_encerramento_warning();

create or replace function check_encerramento_warning()
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  ev record;
  v_target timestamptz;
  v_title text;
  v_body text;
  r record;
begin
  for ev in
    select e.id, e.pelada_id, e.date, e.hora_fim
      from events e
      join peladas p on p.id = e.pelada_id
     where e.status = 'em_jogo'
       and p.auto_encerramento_enabled
       and e.hora_fim is not null
       and e.encerramento_warning_sent_at is null
  loop
    v_target := (to_date(ev.date, 'DD/MM/YYYY')::text || ' ' || ev.hora_fim)::timestamp at time zone 'America/Recife';
    if timezone('America/Recife', now()) < v_target - interval '15 minutes' then continue; end if;
    if timezone('America/Recife', now()) >= v_target then continue; end if;

    v_title := 'Pelada perto de encerrar';
    v_body := 'Encerramento automático às ' || ev.hora_fim || '. Ainda rolando? Ajuste o horário de término se precisar de mais tempo.';
    for r in select user_id from notif_organizer_recipients(ev.pelada_id) loop
      insert into notifications (user_id, pelada_id, event_id, type, title, body)
      values (r.user_id, ev.pelada_id, ev.id, 'encerramento_warning', v_title, v_body);
      perform notif_fire_push(r.user_id, v_title, v_body);
    end loop;
    update events set encerramento_warning_sent_at = now() where id = ev.id;
  end loop;
end;
$$;

revoke all on function check_encerramento_warning() from public;
revoke execute on function check_encerramento_warning() from anon;
grant execute on function check_encerramento_warning() to authenticated;

create or replace function auto_close_peladas()
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  r record;
begin
  for r in
    select e.id
      from events e
      join peladas p on p.id = e.pelada_id
     where e.status = 'em_jogo'
       and p.auto_encerramento_enabled
       and e.hora_fim is not null
       and timezone('America/Recife', now()) >= (to_date(e.date, 'DD/MM/YYYY') + e.hora_fim::time + interval '20 minutes')
  loop
    begin
      perform archive_pelada_history(r.id);
      update events set status = 'finalizada', roster_closed = false, match_state = null
       where id = r.id;
    exception when others then
      raise warning 'auto_close_peladas failed for event %: %', r.id, sqlerrm;
    end;
  end loop;
end;
$$;

revoke all on function auto_close_peladas() from public;
revoke execute on function auto_close_peladas() from anon;
grant execute on function auto_close_peladas() to authenticated;

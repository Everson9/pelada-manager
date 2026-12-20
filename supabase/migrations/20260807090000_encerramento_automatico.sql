-- Encerramento automático: contraparte da abertura automática. Se a rodada
-- ainda estiver "em_jogo" quando o horário de término (events.hora_fim)
-- passar, ela se finaliza sozinha — mesmo padrão oportunista de
-- auto_open_peladas/check_payment_reminders (checado a cada pullRemote,
-- sem pg_cron neste projeto). Desligado por padrão: é destrutivo o
-- suficiente (arquiva histórico, fecha votação) pra exigir opt-in.

alter table peladas add column if not exists default_hora_fim text;
alter table peladas add column if not exists auto_encerramento_enabled boolean not null default false;
alter table events add column if not exists hora_fim text;

-- archive_pelada_history exigia is_pelada_organizer incondicionalmente — certo
-- pro botão manual "Finalizar Pelada", mas bloquearia o trigger automático
-- (chamado por QUALQUER usuário logado durante o próprio pull, não
-- necessariamente organizador daquela pelada). Em vez de duplicar a função
-- inteira, adiciona uma segunda via de autorização: só passa se o evento for
-- REALMENTE elegível pro auto-encerramento (toggle ligado, ainda em_jogo,
-- hora_fim configurada e já vencida) — igual o padrão de re-validação
-- server-side já usado em auto_open_peladas.
create or replace function archive_pelada_history(
  p_event_id uuid,
  p_voting_window_hours integer default 5
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_pelada_id uuid;
  v_started_at timestamptz;
  v_matches_played integer;
  v_history_id uuid;
  v_eligible_voters integer;
  v_status text;
  v_date text;
  v_hora_fim text;
  v_auto_encerramento_enabled boolean;
  v_auto_eligible boolean := false;
begin
  select pelada_id, match_day_started_at, matches_played, status, date, hora_fim
    into v_pelada_id, v_started_at, v_matches_played, v_status, v_date, v_hora_fim
    from events where id = p_event_id;

  if v_pelada_id is null then raise exception 'evento não encontrado'; end if;

  if not is_pelada_organizer(v_pelada_id) then
    select auto_encerramento_enabled into v_auto_encerramento_enabled
      from peladas where id = v_pelada_id;
    if v_auto_encerramento_enabled and v_status = 'em_jogo' and v_hora_fim is not null then
      v_auto_eligible := timezone('America/Recife', now()) >= (to_date(v_date, 'DD/MM/YYYY') + v_hora_fim::time);
    end if;
    if not v_auto_eligible then
      raise exception 'apenas diretoria pode finalizar a pelada';
    end if;
  end if;

  insert into pelada_history (pelada_id, event_id, started_at, finished_at, matches_count, voting_closes_at)
  values (v_pelada_id, p_event_id, v_started_at, now(), coalesce(v_matches_played, 0), now())
  returning id into v_history_id;

  insert into pelada_history_participants
    (history_id, member_id, name, gols_dia, assistencias_dia, faltas_dia, games_played)
  select v_history_id, m.id, m.name, ep.gols_dia, ep.assistencias_dia, ep.faltas_dia,
         coalesce(ep.games_played, 0)
    from event_participants ep
    join members m on m.id = ep.member_id
   where ep.event_id = p_event_id and ep.presente = true;

  select count(*) into v_eligible_voters
    from pelada_history_participants hp
    join members m on m.id = hp.member_id
   where hp.history_id = v_history_id and m.user_id is not null;

  if v_eligible_voters >= 2 then
    update pelada_history
       set voting_closes_at = now() + (p_voting_window_hours || ' hours')::interval
     where id = v_history_id;
  end if;

  delete from members m
   using event_participants ep
   where ep.event_id = p_event_id and ep.member_id = m.id and m.is_guest = true;

  return v_history_id;
end;
$$;

revoke all on function archive_pelada_history(uuid, integer) from public;
revoke execute on function archive_pelada_history(uuid, integer) from anon;
grant execute on function archive_pelada_history(uuid, integer) to authenticated;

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
       and timezone('America/Recife', now()) >= (to_date(e.date, 'DD/MM/YYYY') + e.hora_fim::time)
  loop
    begin
      perform archive_pelada_history(r.id);
    exception when others then
      -- um evento com dado inconsistente não pode travar o resto do loop —
      -- mesma postura defensiva do auto_open_peladas.
      raise warning 'auto_close_peladas failed for event %: %', r.id, sqlerrm;
    end;
  end loop;
end;
$$;

revoke all on function auto_close_peladas() from public;
revoke execute on function auto_close_peladas() from anon;
grant execute on function auto_close_peladas() to authenticated;

-- Novos tipos de evento de partida (matchday.tsx): desarme e defesa difícil,
-- ao lado de gol/assistência/falta que já existiam. Mesmo padrão de stat
-- cumulativo (members) + placar do dia (event_participants) + snapshot de
-- histórico (pelada_history_participants) usado pelos três originais.

alter table members add column if not exists desarmes integer not null default 0;
alter table members add column if not exists defesas_dificeis integer not null default 0;

alter table event_participants add column if not exists desarmes_dia integer not null default 0;
alter table event_participants add column if not exists defesas_dificeis_dia integer not null default 0;

alter table pelada_history_participants add column if not exists desarmes_dia integer not null default 0;
alter table pelada_history_participants add column if not exists defesas_dificeis_dia integer not null default 0;

-- archive_pelada_history copia gols_dia/assistencias_dia/faltas_dia do
-- event_participants pro snapshot de histórico — precisa copiar os dois
-- novos campos também. Resto da função idêntico à versão anterior
-- (20260807090000_encerramento_automatico.sql).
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
    (history_id, member_id, name, gols_dia, assistencias_dia, faltas_dia, desarmes_dia, defesas_dificeis_dia, games_played)
  select v_history_id, m.id, m.name, ep.gols_dia, ep.assistencias_dia, ep.faltas_dia,
         ep.desarmes_dia, ep.defesas_dificeis_dia, coalesce(ep.games_played, 0)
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

-- Perfil evolutivo por pelada -------------------------------------------------
-- A fonte de verdade continua sendo o histórico imutável da rodada. XP nunca é
-- aceito do cliente: é derivado de participações, partidas, gols, assistências
-- e avaliações agregadas no app.

alter table event_participants
  add column if not exists games_played integer not null default 0;

alter table pelada_history_participants
  add column if not exists games_played integer not null default 0;

-- Históricos anteriores não tinham a contagem individual. A melhor informação
-- disponível é o total de partidas daquela pelada, atribuído a quem constou
-- presente no snapshot. Daqui para frente o valor é o contador individual real.
update pelada_history_participants hp
   set games_played = h.matches_count
  from pelada_history h
 where h.id = hp.history_id
   and hp.games_played = 0
   and h.matches_count > 0;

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
begin
  select pelada_id, match_day_started_at, matches_played
    into v_pelada_id, v_started_at, v_matches_played
    from events where id = p_event_id;

  if v_pelada_id is null then raise exception 'evento não encontrado'; end if;
  if not is_pelada_organizer(v_pelada_id) then
    raise exception 'apenas diretoria pode finalizar a pelada';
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

  return v_history_id;
end;
$$;

revoke all on function archive_pelada_history(uuid, integer) from public;
revoke execute on function archive_pelada_history(uuid, integer) from anon;
grant execute on function archive_pelada_history(uuid, integer) to authenticated;

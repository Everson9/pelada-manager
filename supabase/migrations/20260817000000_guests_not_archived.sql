-- Convidado ("Fase 2: brought by another member for a single round, no login,
-- no lasting profile" — comentário original em types.ts) nunca deveria virar
-- registro permanente, mas `archive_pelada_history` arquivava todo mundo
-- presente sem distinguir convidado de membro de conta: gols/assistências iam
-- pro Ranking, e o convidado virava candidato votável no Tribunal — dado que
-- ninguém nunca vai poder acessar, porque não existe conta pra reivindicar, e
-- que pode ficar contraditório se essa mesma pessoa criar conta depois com
-- outro nome e nunca mais aparecer como aquele "convidado" antigo.
--
-- A única coisa que a pelada precisa rastrear de um convidado é o financeiro
-- (dar baixa na diária) — isso já é resolvido por `diarista_pagamentos`, que
-- sobrevive à exclusão do convidado (`on delete set null`, migration
-- 20260809140000). Resultado do voto/estrela/estatística de convidado nunca
-- teve função nenhuma pra ele.
--
-- Só afeta rodadas arquivadas DAQUI PRA FRENTE. Dado já gravado de convidado
-- em rodadas antigas continua no banco até decisão explícita de limpar.
create or replace function archive_pelada_history(p_event_id uuid, p_voting_window_hours integer default 5)
returns uuid language plpgsql security definer set search_path = public as $function$
declare
  v_pelada_id uuid; v_started_at timestamptz; v_matches_played integer; v_history_id uuid;
  v_eligible_voters integer; v_status text; v_date text; v_hora_fim text;
  v_auto_encerramento_enabled boolean; v_auto_eligible boolean := false; v_season_id uuid;
begin
  select pelada_id, match_day_started_at, matches_played, status, date, hora_fim into v_pelada_id, v_started_at, v_matches_played, v_status, v_date, v_hora_fim from events where id = p_event_id;
  if v_pelada_id is null then raise exception 'evento não encontrado'; end if;
  if not is_pelada_organizer(v_pelada_id) then
    select auto_encerramento_enabled into v_auto_encerramento_enabled from peladas where id = v_pelada_id;
    if v_auto_encerramento_enabled and v_status = 'em_jogo' and v_hora_fim is not null then v_auto_eligible := timezone('America/Recife', now()) >= (to_date(v_date, 'DD/MM/YYYY') + v_hora_fim::time); end if;
    if not v_auto_eligible then raise exception 'apenas diretoria pode finalizar a pelada'; end if;
  end if;
  v_season_id := season_id_for_date(v_pelada_id, (timezone('America/Recife', now()))::date, true);
  insert into pelada_history (pelada_id, event_id, season_id, started_at, finished_at, matches_count, voting_closes_at) values (v_pelada_id, p_event_id, v_season_id, v_started_at, now(), coalesce(v_matches_played, 0), now()) returning id into v_history_id;
  insert into pelada_history_participants (history_id, member_id, name, gols_dia, assistencias_dia, faltas_dia, desarmes_dia, defesas_dificeis_dia, vitorias_dia, empates_dia, derrotas_dia, games_played)
  select v_history_id, m.id, m.name, ep.gols_dia, ep.assistencias_dia, ep.faltas_dia, ep.desarmes_dia, ep.defesas_dificeis_dia, ep.vitorias_dia, ep.empates_dia, ep.derrotas_dia, coalesce(ep.games_played, 0)
    from event_participants ep join members m on m.id = ep.member_id
   where ep.event_id = p_event_id and ep.presente = true and m.is_guest = false;
  select count(*) into v_eligible_voters from pelada_history_participants hp join members m on m.id = hp.member_id where hp.history_id = v_history_id and m.user_id is not null;
  if v_eligible_voters >= 2 then update pelada_history set voting_closes_at = now() + (p_voting_window_hours || ' hours')::interval where id = v_history_id; end if;
  return v_history_id;
end;
$function$;

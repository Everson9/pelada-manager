-- Rodada nova nunca entra em temporada congelada.
--
-- `season_id_for_date` responde "qual temporada contém esta data" e é usada por
-- dois caminhos com necessidades opostas:
--
--   - `archive_pelada_history` (rodada NOVA sendo arquivada) não pode escolher
--     uma temporada `finished`: o ranking dela está congelado e o `summary` já
--     foi calculado, então a rodada entraria num resultado fechado e a
--     retrospectiva passaria a mentir.
--   - `restamp_pelada_history` (histórico ANTIGO sendo recolocado) PRECISA
--     escolher temporadas encerradas — são justamente elas que devem receber as
--     rodadas passadas de volta.
--
-- Um parâmetro separa os dois casos, em vez de duas funções que sairiam do ar
-- uma da outra. Apareceu de verdade: a `Pelada Teste` ficou com a `T1 2026`
-- encerrada cobrindo o dia de hoje.

create or replace function season_id_for_date(
  p_pelada_id uuid,
  p_on date,
  p_exclude_finished boolean default false
)
returns uuid language sql stable security definer set search_path = public as $$
  select id from pelada_seasons
   where pelada_id = p_pelada_id
     and p_on >= starts_on
     and (ends_on is null or p_on <= ends_on)
     and (not p_exclude_finished or status <> 'finished')
   order by starts_on desc
   limit 1;
$$;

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
  -- Fora do calendário, ou só dentro de uma temporada já encerrada, o carimbo
  -- fica nulo: a rodada aparece no histórico completo e a aba Temporada avisa.
  v_season_id := season_id_for_date(v_pelada_id, (timezone('America/Recife', now()))::date, true);
  insert into pelada_history (pelada_id, event_id, season_id, started_at, finished_at, matches_count, voting_closes_at) values (v_pelada_id, p_event_id, v_season_id, v_started_at, now(), coalesce(v_matches_played, 0), now()) returning id into v_history_id;
  insert into pelada_history_participants (history_id, member_id, name, gols_dia, assistencias_dia, faltas_dia, desarmes_dia, defesas_dificeis_dia, vitorias_dia, empates_dia, derrotas_dia, games_played)
  select v_history_id, m.id, m.name, ep.gols_dia, ep.assistencias_dia, ep.faltas_dia, ep.desarmes_dia, ep.defesas_dificeis_dia, ep.vitorias_dia, ep.empates_dia, ep.derrotas_dia, coalesce(ep.games_played, 0) from event_participants ep join members m on m.id = ep.member_id where ep.event_id = p_event_id and ep.presente = true;
  select count(*) into v_eligible_voters from pelada_history_participants hp join members m on m.id = hp.member_id where hp.history_id = v_history_id and m.user_id is not null;
  if v_eligible_voters >= 2 then update pelada_history set voting_closes_at = now() + (p_voting_window_hours || ' hours')::interval where id = v_history_id; end if;
  return v_history_id;
end;
$function$;

revoke all on function season_id_for_date(uuid, date, boolean) from public;
revoke execute on function season_id_for_date(uuid, date, boolean) from anon, authenticated;

-- A assinatura de 2 argumentos deixou de existir (ganhou parâmetro com default),
-- mas o Postgres mantém a antiga como sobrecarga separada. Some, pra não ficar
-- uma segunda versão sem a guarda.
drop function if exists season_id_for_date(uuid, date);

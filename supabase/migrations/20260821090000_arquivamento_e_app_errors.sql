-- Dois achados mecânicos da auditoria de 2026-08-21.

-- ---------------------------------------------------------------------------
-- 1. `archive_pelada_history` deixava NÃO-MEMBRO arquivar pelo caminho
--    automático.
--
-- A função exige diretoria... ou, se não for, aceita o "caminho de
-- encerramento automático": pelada com `auto_encerramento_enabled`, rodada
-- `em_jogo` e horário de fim já passado. Esse ramo não checa NADA sobre quem
-- chamou. Qualquer conta logada que soubesse um `event_id` podia finalizar a
-- rodada de um grupo alheio — e o unique index criado em 20260821010000 limita
-- a duplicação, não isso.
--
-- Não dá pra simplesmente exigir diretoria: o ramo existe justamente porque o
-- encerramento automático é disparado sem ser por um organizador. Ele roda por
-- dois caminhos legítimos:
--   - `pg_cron`, como superusuário, sem JWT — `auth.uid()` é nulo;
--   - um cliente da própria pelada que percebeu que passou da hora.
--
-- Então a regra vira: sem JWT, é chamada interna e passa; com JWT, tem que ser
-- pelo menos membro da pelada. E `anon` perde o execute — sem isso, bastaria
-- chamar sem login pra cair no ramo "interno".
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
    -- Chamada com usuário identificado só vale se ele pertence à pelada.
    -- `auth.uid()` nulo = `pg_cron`/service role, que já são internos.
    if auth.uid() is not null and not is_pelada_member(v_pelada_id) then
      raise exception 'apenas participantes desta pelada podem finalizar a rodada';
    end if;
  end if;
  v_season_id := season_id_for_date(v_pelada_id, (timezone('America/Recife', now()))::date, true);
  insert into pelada_history (pelada_id, event_id, season_id, started_at, finished_at, matches_count, voting_closes_at) values (v_pelada_id, p_event_id, v_season_id, v_started_at, now(), coalesce(v_matches_played, 0), now()) returning id into v_history_id;
  insert into pelada_history_participants (history_id, member_id, name, gols_dia, assistencias_dia, faltas_dia, desarmes_dia, defesas_dificeis_dia, defesas_dia, dribles_dia, vitorias_dia, empates_dia, derrotas_dia, games_played)
  select v_history_id, m.id, m.name, ep.gols_dia, ep.assistencias_dia, ep.faltas_dia, ep.desarmes_dia, ep.defesas_dificeis_dia, ep.defesas_dia, ep.dribles_dia, ep.vitorias_dia, ep.empates_dia, ep.derrotas_dia, coalesce(ep.games_played, 0)
    from event_participants ep join members m on m.id = ep.member_id
   where ep.event_id = p_event_id and ep.presente = true and m.is_guest = false;
  select count(*) into v_eligible_voters from pelada_history_participants hp join members m on m.id = hp.member_id where hp.history_id = v_history_id and m.user_id is not null;
  if v_eligible_voters >= 2 then update pelada_history set voting_closes_at = now() + (p_voting_window_hours || ' hours')::interval where id = v_history_id; end if;
  return v_history_id;
end;
$function$;

revoke all on function archive_pelada_history(uuid, integer) from public;
revoke execute on function archive_pelada_history(uuid, integer) from anon;
grant execute on function archive_pelada_history(uuid, integer) to authenticated;

-- ---------------------------------------------------------------------------
-- 2. `app_errors` aceitava insert anônimo-de-fato e sem teto.
--
-- A policy era `with check (user_id is null or user_id = auth.uid())`. O
-- `user_id is null` abria a porta: qualquer conta logada podia despejar linhas
-- não atribuíveis a ninguém, num volume qualquer. Tabela de diagnóstico vira
-- vetor de encher banco — e o banco é o recurso mais caro do plano.
--
-- Agora toda linha pertence a quem escreveu. O default cobre a corrida em que
-- a sessão existe mas `getSession()` ainda não respondeu no cliente: omitir a
-- coluna passa a gravar o usuário certo em vez de nulo.
alter table app_errors alter column user_id set default auth.uid();

drop policy if exists "authenticated users report own errors" on app_errors;
create policy "authenticated users report own errors" on app_errors
  for insert to authenticated
  with check (user_id = auth.uid());

-- Teto de volume. Atribuir a linha resolve o anonimato, não a quantidade: uma
-- conta em loop de erro (ou de má-fé) ainda escreveria sem limite. 50 por 10
-- minutos é folgado pra diagnóstico real — um app quebrado de verdade reporta
-- o suficiente pra investigar bem antes disso — e barra o despejo.
create index if not exists app_errors_user_occurred_idx
  on app_errors (user_id, occurred_at desc);

create or replace function trg_app_errors_rate_limit()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_recentes int;
begin
  if new.user_id is null then
    return new;
  end if;
  select count(*) into v_recentes
  from app_errors
  where user_id = new.user_id
    and occurred_at > now() - interval '10 minutes';
  if v_recentes >= 50 then
    -- Silenciosamente descarta em vez de estourar: `reportError` é
    -- best-effort de propósito e engole exceção, então um `raise` aqui só
    -- gastaria round-trip pra nada. Retornar null cancela o INSERT.
    return null;
  end if;
  return new;
end;
$$;

drop trigger if exists app_errors_rate_limit on app_errors;
create trigger app_errors_rate_limit
  before insert on app_errors
  for each row execute function trg_app_errors_rate_limit();

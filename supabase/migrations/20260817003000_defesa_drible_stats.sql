-- Duas estatísticas novas: defesa normal (rotineira) e drible, separadas de
-- "defesa difícil" (que já existia). Pedido do dono: defesa difícil vale mais
-- ponto que a normal, e os dois números juntos servem pro título "Paredão"
-- no resumo pós-rodada; drible alimenta o título "Bruxo".

alter table event_participants add column if not exists defesas_dia integer not null default 0;
alter table event_participants add column if not exists dribles_dia integer not null default 0;
alter table pelada_history_participants add column if not exists defesas_dia integer not null default 0;
alter table pelada_history_participants add column if not exists dribles_dia integer not null default 0;
-- `members.defesas`/`members.dribles` (carreira acumulada) foram esquecidos
-- aqui na primeira passada — essa migration já tinha sido aplicada no remoto
-- quando o esquecimento foi achado, então a correção foi pra
-- 20260817004000_member_career_defesa_drible.sql em vez de editar este
-- arquivo (editar migration já aplicada não repropaga pro banco).

-- Arquivamento passa a carregar os dois campos novos.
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
  insert into pelada_history_participants (history_id, member_id, name, gols_dia, assistencias_dia, faltas_dia, desarmes_dia, defesas_dificeis_dia, defesas_dia, dribles_dia, vitorias_dia, empates_dia, derrotas_dia, games_played)
  select v_history_id, m.id, m.name, ep.gols_dia, ep.assistencias_dia, ep.faltas_dia, ep.desarmes_dia, ep.defesas_dificeis_dia, ep.defesas_dia, ep.dribles_dia, ep.vitorias_dia, ep.empates_dia, ep.derrotas_dia, coalesce(ep.games_played, 0)
    from event_participants ep join members m on m.id = ep.member_id
   where ep.event_id = p_event_id and ep.presente = true and m.is_guest = false;
  select count(*) into v_eligible_voters from pelada_history_participants hp join members m on m.id = hp.member_id where hp.history_id = v_history_id and m.user_id is not null;
  if v_eligible_voters >= 2 then update pelada_history set voting_closes_at = now() + (p_voting_window_hours || ' hours')::interval where id = v_history_id; end if;
  return v_history_id;
end;
$function$;

-- `create or replace` não muda a lista de colunas de retorno de uma função
-- existente — precisa dropar antes. `pelada_season_ranking` depende de
-- `pelada_stat_totals`, então a ordem importa (dependente primeiro).
drop function if exists pelada_season_ranking(uuid, uuid, date, date);
drop function if exists pelada_stat_totals(uuid, uuid, date, date);

-- Agregação do Ranking passa a somar os dois campos novos também.
create or replace function pelada_stat_totals(
  p_pelada_id uuid,
  p_season_id uuid default null,
  p_since date default null,
  p_until date default null
)
returns table (
  member_id uuid, name text, gols bigint, assistencias bigint, desarmes bigint,
  defesas_dificeis bigint, defesas bigint, dribles bigint, faltas bigint, vitorias bigint, empates bigint,
  derrotas bigint, jogos bigint, rodadas bigint
)
language sql stable security definer set search_path = public as $$
  select hp.member_id,
         max(hp.name) as name,
         coalesce(sum(hp.gols_dia), 0) as gols,
         coalesce(sum(hp.assistencias_dia), 0) as assistencias,
         coalesce(sum(hp.desarmes_dia), 0) as desarmes,
         coalesce(sum(hp.defesas_dificeis_dia), 0) as defesas_dificeis,
         coalesce(sum(hp.defesas_dia), 0) as defesas,
         coalesce(sum(hp.dribles_dia), 0) as dribles,
         coalesce(sum(hp.faltas_dia), 0) as faltas,
         coalesce(sum(hp.vitorias_dia), 0) as vitorias,
         coalesce(sum(hp.empates_dia), 0) as empates,
         coalesce(sum(hp.derrotas_dia), 0) as derrotas,
         coalesce(sum(hp.games_played), 0) as jogos,
         count(distinct h.id) as rodadas
  from pelada_history h
  join pelada_history_participants hp on hp.history_id = h.id
  where h.pelada_id = p_pelada_id
    and (p_season_id is null or h.season_id = p_season_id)
    and (p_since is null or h.finished_at >= p_since::timestamptz)
    and (p_until is null or h.finished_at < (p_until + 1)::timestamptz)
  group by hp.member_id
  -- Mesma regra da REGRA-04: gols → assistências → desarmes → defesas
  -- difíceis segue definindo o pódio. Defesa normal e drible entram na soma
  -- mas não mudam a ordenação clássica.
  having coalesce(sum(hp.gols_dia), 0) > 0
      or coalesce(sum(hp.assistencias_dia), 0) > 0
      or coalesce(sum(hp.desarmes_dia), 0) > 0
      or coalesce(sum(hp.defesas_dificeis_dia), 0) > 0
      or coalesce(sum(hp.defesas_dia), 0) > 0
      or coalesce(sum(hp.dribles_dia), 0) > 0
  order by 3 desc, 4 desc, 5 desc, 6 desc;
$$;

create or replace function pelada_season_ranking(
  p_pelada_id uuid,
  p_season_id uuid default null,
  p_since date default null,
  p_until date default null
)
returns table (
  member_id uuid, name text, gols bigint, assistencias bigint, desarmes bigint,
  defesas_dificeis bigint, defesas bigint, dribles bigint, faltas bigint, vitorias bigint, empates bigint,
  derrotas bigint, jogos bigint, rodadas bigint
)
language plpgsql stable security definer set search_path = public as $$
begin
  if not (is_pelada_member(p_pelada_id) or is_pelada_organizer(p_pelada_id)) then
    raise exception 'sem acesso a esta pelada';
  end if;
  return query select * from pelada_stat_totals(p_pelada_id, p_season_id, p_since, p_until);
end;
$$;

-- Contestação passa a aceitar os dois campos novos, mesmo tratamento dos
-- outros 5 (aprovação da diretoria via resolve_stat_contestation, que já é
-- genérica por SQL dinâmico — não precisa mudar).
create or replace function submit_stat_contestation(p_history_id uuid, p_changes jsonb)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_pelada_id uuid;
  v_member_id uuid;
  v_enabled boolean;
  v_allowed_keys text[] := array['gols_dia', 'assistencias_dia', 'faltas_dia', 'desarmes_dia', 'defesas_dificeis_dia', 'defesas_dia', 'dribles_dia'];
  v_key text;
begin
  select pelada_id into v_pelada_id from pelada_history where id = p_history_id;
  if v_pelada_id is null then
    raise exception 'rodada não encontrada';
  end if;

  select contestar_stats_enabled into v_enabled from peladas where id = v_pelada_id;
  if coalesce(v_enabled, true) = false then
    raise exception 'contestação de estatísticas está desativada nessa pelada';
  end if;

  select m.id into v_member_id
    from members m where m.pelada_id = v_pelada_id and m.user_id = auth.uid();
  if v_member_id is null then
    raise exception 'você não é membro desta pelada';
  end if;

  if not exists (
    select 1 from pelada_history_participants
    where history_id = p_history_id and member_id = v_member_id
  ) then
    raise exception 'você não jogou esta rodada';
  end if;

  if p_changes is null or p_changes = '{}'::jsonb then
    raise exception 'nada pra contestar';
  end if;

  for v_key in select jsonb_object_keys(p_changes) loop
    if not (v_key = any(v_allowed_keys)) then
      raise exception 'campo inválido: %', v_key;
    end if;
    if jsonb_typeof(p_changes -> v_key) != 'number' or (p_changes ->> v_key)::numeric < 0 then
      raise exception 'valor inválido pra %', v_key;
    end if;
  end loop;

  delete from stat_contestations
    where history_id = p_history_id and member_id = v_member_id and status = 'pending';

  insert into stat_contestations (history_id, pelada_id, member_id, changes)
  values (p_history_id, v_pelada_id, v_member_id, p_changes);
end;
$$;

-- `drop function` apaga os grants junto com o objeto — reaplicar é
-- obrigatório, senão as funções recriadas voltam com o default privilege que
-- o Supabase concede a anon/authenticated na criação (a mesma lição da
-- migration 20260815091000: revoke from public sozinho não fecha nada).
revoke all on function pelada_stat_totals(uuid, uuid, date, date) from public;
revoke execute on function pelada_stat_totals(uuid, uuid, date, date) from anon, authenticated;
revoke all on function pelada_season_ranking(uuid, uuid, date, date) from public;
revoke execute on function pelada_season_ranking(uuid, uuid, date, date) from anon;
grant execute on function pelada_season_ranking(uuid, uuid, date, date) to authenticated;

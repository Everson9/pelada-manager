-- Temporadas viram CALENDÁRIO.
--
-- Antes: a temporada corrente era a linha com `status = 'active'`, garantida
-- por um índice único parcial. Isso obriga alguém a lembrar de encerrar; até
-- lembrar, toda rodada nova entra na temporada errada e nada na tela
-- contradiz. Agora a diretoria define os intervalos de datas de uma vez e a
-- rodada cai na temporada cujo intervalo contém a data em que ela terminou.
--
-- "Corrente" passa a ser derivado (hoje está dentro de qual intervalo?), então
-- não existe job de virada pra falhar em silêncio. `status` continua na tabela
-- com um significado estreito: 'finished' = congelada com `summary` gravado.
-- Ver .specs/features/temporadas/design.md.

alter table pelada_seasons add column if not exists ends_on date;

alter table pelada_seasons drop constraint if exists pelada_seasons_status_check;
alter table pelada_seasons add constraint pelada_seasons_status_check
  check (status in ('planned', 'active', 'finished'));

alter table pelada_seasons drop constraint if exists pelada_seasons_range_check;
alter table pelada_seasons add constraint pelada_seasons_range_check
  check (ends_on is null or ends_on >= starts_on);

-- "Só uma ativa por pelada" deixou de ser a regra: um calendário tem várias
-- temporadas ao mesmo tempo, todas menos uma no futuro ou no passado.
drop index if exists one_active_season_per_pelada;

create index if not exists pelada_history_pelada_finished_idx
  on pelada_history (pelada_id, finished_at desc);

-- O que precisa ser garantido no banco agora é que os intervalos não se
-- sobreponham. Um `exclusion constraint` seria o caminho natural, mas exige a
-- extensão `btree_gist`, que este projeto não tem — e a spec proíbe dependência
-- nova. Trigger resolve com a vantagem de poder dizer QUAL temporada bateu, que
-- é exatamente o texto que a interface mostra.
create or replace function assert_season_range_free()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_conflict text;
begin
  -- Limite superior EXCLUSIVO (`ends_on + 1`) e nulo = sem fim. Evita
  -- `daterange(x, 'infinity', '[]')`, que o Postgres rejeita por não conseguir
  -- canonizar um limite infinito inclusivo.
  select name into v_conflict
  from pelada_seasons
  where pelada_id = new.pelada_id
    and id <> new.id
    and daterange(starts_on, case when ends_on is null then null else ends_on + 1 end)
        && daterange(new.starts_on, case when new.ends_on is null then null else new.ends_on + 1 end)
  limit 1;

  if v_conflict is not null then
    raise exception 'O período escolhido se sobrepõe à temporada "%".', v_conflict
      using errcode = 'check_violation';
  end if;
  return new;
end;
$$;

drop trigger if exists pelada_seasons_no_overlap on pelada_seasons;
create trigger pelada_seasons_no_overlap
  before insert or update of starts_on, ends_on, pelada_id on pelada_seasons
  for each row execute function assert_season_range_free();

-- ---------------------------------------------------------------------------
-- Agregação compartilhada
-- ---------------------------------------------------------------------------

-- Uma única fonte pra somar estatística de jogador, usada tanto pelo ranking
-- da tela quanto pelo `summary` da retrospectiva. Se a regra de ordenação
-- mudar, muda nos dois ao mesmo tempo — separadas, elas divergiriam com o
-- tempo e o pódio da retrospectiva contradiria o pódio do ranking.
create or replace function pelada_stat_totals(
  p_pelada_id uuid,
  p_season_id uuid default null,
  p_since date default null,
  p_until date default null
)
returns table (
  member_id uuid, name text, gols bigint, assistencias bigint, desarmes bigint,
  defesas_dificeis bigint, faltas bigint, vitorias bigint, empates bigint,
  derrotas bigint, jogos bigint, rodadas bigint
)
language sql stable security definer set search_path = public as $$
  select hp.member_id,
         max(hp.name) as name,
         coalesce(sum(hp.gols_dia), 0) as gols,
         coalesce(sum(hp.assistencias_dia), 0) as assistencias,
         coalesce(sum(hp.desarmes_dia), 0) as desarmes,
         coalesce(sum(hp.defesas_dificeis_dia), 0) as defesas_dificeis,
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
  -- Mesma ordem da REGRA-04 do redesenho: gols → assistências → desarmes →
  -- defesas difíceis. Mudar isso muda quem sobe no pódio.
  having coalesce(sum(hp.gols_dia), 0) > 0
      or coalesce(sum(hp.assistencias_dia), 0) > 0
      or coalesce(sum(hp.desarmes_dia), 0) > 0
      or coalesce(sum(hp.defesas_dificeis_dia), 0) > 0
  order by 3 desc, 4 desc, 5 desc, 6 desc;
$$;

-- ---------------------------------------------------------------------------
-- Leitura
-- ---------------------------------------------------------------------------

create or replace function pelada_season_ranking(
  p_pelada_id uuid,
  p_season_id uuid default null,
  p_since date default null,
  p_until date default null
)
returns table (
  member_id uuid, name text, gols bigint, assistencias bigint, desarmes bigint,
  defesas_dificeis bigint, faltas bigint, vitorias bigint, empates bigint,
  derrotas bigint, jogos bigint, rodadas bigint
)
language plpgsql stable security definer set search_path = public as $$
begin
  -- Ranking é leitura de qualquer membro; o gate Pro é a tela (PaywallCard),
  -- não o servidor: travar aqui congelaria o histórico de quem oscila de plano.
  if not (is_pelada_member(p_pelada_id) or is_pelada_organizer(p_pelada_id)) then
    raise exception 'sem acesso a esta pelada';
  end if;
  return query select * from pelada_stat_totals(p_pelada_id, p_season_id, p_since, p_until);
end;
$$;

-- Retrospectiva. Temporada que venceu PELA DATA nunca passou por
-- `finish_pelada_season`, então não tem `summary` gravado — calcula na hora.
create or replace function pelada_season_summary(p_season_id uuid)
returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare v_season pelada_seasons; v_summary jsonb;
begin
  select * into v_season from pelada_seasons where id = p_season_id;
  if v_season.id is null then raise exception 'temporada não encontrada'; end if;
  if not (is_pelada_member(v_season.pelada_id) or is_pelada_organizer(v_season.pelada_id)) then
    raise exception 'sem acesso a esta pelada';
  end if;
  if v_season.summary is not null then return v_season.summary; end if;

  select jsonb_build_object(
    'rounds', (select count(*) from pelada_history where season_id = v_season.id),
    'matches', (select coalesce(sum(matches_count), 0) from pelada_history where season_id = v_season.id),
    'players', (select count(*) from pelada_stat_totals(v_season.pelada_id, v_season.id)),
    'goals', (select coalesce(sum(t.gols), 0) from pelada_stat_totals(v_season.pelada_id, v_season.id) t),
    'leaders', coalesce((
      select jsonb_agg(jsonb_build_object(
        'memberId', t.member_id, 'name', t.name, 'gols', t.gols,
        'assistencias', t.assistencias, 'desarmes', t.desarmes,
        'defesasDificeis', t.defesas_dificeis, 'faltas', t.faltas, 'jogos', t.jogos))
      from (select * from pelada_stat_totals(v_season.pelada_id, v_season.id) limit 3) t
    ), '[]'::jsonb)
  ) into v_summary;
  return v_summary;
end;
$$;

-- ---------------------------------------------------------------------------
-- Escrita
-- ---------------------------------------------------------------------------

-- A regra de carimbo, isolada: qual temporada contém esta data? Definida antes
-- de quem a usa para que a migration rode limpa num banco novo.
create or replace function season_id_for_date(p_pelada_id uuid, p_on date)
returns uuid language sql stable security definer set search_path = public as $$
  select id from pelada_seasons
   where pelada_id = p_pelada_id
     and p_on >= starts_on
     and (ends_on is null or p_on <= ends_on)
   order by starts_on desc
   limit 1;
$$;

-- Cria avulsa (p_season_id nulo) ou ajusta nome/datas de uma existente.
-- Devolve, junto, quantas rodadas JÁ ARQUIVADAS mudariam de temporada se o
-- recarimbo fosse aplicado — a interface pergunta antes de chamar
-- `restamp_pelada_history`. Reescrever histórico em silêncio é a forma mais
-- rápida de o dono deixar de confiar no ranking.
create or replace function upsert_pelada_season(
  p_pelada_id uuid,
  p_name text,
  p_starts_on date,
  p_ends_on date default null,
  p_season_id uuid default null
)
-- Os nomes de saída levam `out_` porque `season_id` também é coluna de
-- `pelada_history` — sem o prefixo, o `is distinct from` da contagem abaixo
-- resolveria para o parâmetro de saída em vez da coluna.
returns table (out_season_id uuid, out_rounds_would_move bigint)
language plpgsql security definer set search_path = public as $$
declare v_id uuid; v_status text; v_moved bigint;
begin
  if not is_pelada_organizer(p_pelada_id) then
    raise exception 'apenas dono e diretoria podem mexer nas temporadas';
  end if;
  if p_season_id is not null then
    select status into v_status from pelada_seasons where id = p_season_id and pelada_id = p_pelada_id;
    if v_status is null then raise exception 'temporada não encontrada'; end if;
    if v_status = 'finished' then raise exception 'temporada encerrada não pode ser alterada'; end if;
    update pelada_seasons
       set name = trim(p_name), starts_on = p_starts_on, ends_on = p_ends_on
     where id = p_season_id
     returning id into v_id;
  else
    insert into pelada_seasons (pelada_id, name, starts_on, ends_on, status)
    values (p_pelada_id, trim(p_name), p_starts_on, p_ends_on,
            case when p_starts_on > (timezone('America/Recife', now()))::date then 'planned' else 'active' end)
    returning id into v_id;
  end if;

  select count(*) into v_moved
    from pelada_history h
   where h.pelada_id = p_pelada_id
     and h.season_id is distinct from season_id_for_date(p_pelada_id, (h.finished_at at time zone 'America/Recife')::date);

  return query select v_id, v_moved;
end;
$$;

-- Grava o calendário inteiro do assistente numa transação só. A proposta é
-- validada por completo antes de qualquer insert (CAL-07): falhar no meio
-- deixaria a pelada com meio calendário.
create or replace function plan_pelada_seasons(p_pelada_id uuid, p_seasons jsonb)
returns setof pelada_seasons
language plpgsql security definer set search_path = public as $$
declare item jsonb; v_starts date; v_ends date;
begin
  if not is_pelada_organizer(p_pelada_id) then
    raise exception 'apenas dono e diretoria podem montar o calendário';
  end if;
  if jsonb_typeof(p_seasons) <> 'array' or jsonb_array_length(p_seasons) = 0 then
    raise exception 'calendário vazio';
  end if;

  for item in select * from jsonb_array_elements(p_seasons) loop
    v_starts := (item->>'startsOn')::date;
    v_ends := nullif(item->>'endsOn', '')::date;
    if v_starts is null then raise exception 'temporada sem data de início'; end if;
    if v_ends is not null and v_ends < v_starts then
      raise exception 'A temporada "%" termina antes de começar.', item->>'name';
    end if;
    insert into pelada_seasons (pelada_id, name, starts_on, ends_on, status)
    values (p_pelada_id, trim(item->>'name'), v_starts, v_ends,
            case when v_starts > (timezone('America/Recife', now()))::date then 'planned' else 'active' end);
  end loop;

  return query select * from pelada_seasons where pelada_id = p_pelada_id order by starts_on;
end;
$$;

-- Reaplica a regra de data em todo o histórico da pelada. Só roda quando a
-- diretoria confirma na interface, com a contagem à vista.
create or replace function restamp_pelada_history(p_pelada_id uuid)
returns bigint language plpgsql security definer set search_path = public as $$
declare v_moved bigint;
begin
  if not is_pelada_organizer(p_pelada_id) then
    raise exception 'apenas dono e diretoria podem recarimbar o histórico';
  end if;
  with updated as (
    update pelada_history h
       set season_id = season_id_for_date(p_pelada_id, (h.finished_at at time zone 'America/Recife')::date)
     where h.pelada_id = p_pelada_id
       and h.season_id is distinct from season_id_for_date(p_pelada_id, (h.finished_at at time zone 'America/Recife')::date)
    returning 1
  )
  select count(*) into v_moved from updated;
  return v_moved;
end;
$$;

-- Encerrar ANTES da data vira exceção, não rotina: a virada normal é por data.
-- Puxa `ends_on` pra hoje para que o calendário continue coerente com o que a
-- tela mostra.
create or replace function finish_pelada_season(p_season_id uuid)
returns pelada_seasons
language plpgsql security definer set search_path = public as $$
declare v_season pelada_seasons; v_today date;
begin
  select * into v_season from pelada_seasons where id = p_season_id for update;
  if v_season.id is null then raise exception 'temporada não encontrada'; end if;
  if not is_pelada_organizer(v_season.pelada_id) then raise exception 'apenas diretoria pode encerrar temporada'; end if;
  if v_season.status = 'finished' then raise exception 'esta temporada já foi encerrada'; end if;

  v_today := (timezone('America/Recife', now()))::date;
  update pelada_seasons
     set status = 'finished',
         ended_at = now(),
         ends_on = case when ends_on is null or ends_on > v_today then greatest(v_today, starts_on) else ends_on end,
         summary = pelada_season_summary(p_season_id)
   where id = v_season.id
   returning * into v_season;
  return v_season;
end;
$$;

-- Criação avulsa antiga: mantida por compatibilidade com o cliente publicado
-- (OTA pode demorar a chegar em todo mundo), agora delegando pro caminho novo.
create or replace function create_pelada_season(p_pelada_id uuid, p_name text, p_starts_on date default current_date)
returns pelada_seasons
language plpgsql security definer set search_path = public as $$
declare v_id uuid; v_season pelada_seasons;
begin
  select out_season_id into v_id from upsert_pelada_season(p_pelada_id, p_name, coalesce(p_starts_on, current_date), null, null);
  select * into v_season from pelada_seasons where id = v_id;
  return v_season;
end;
$$;

-- Carimbo por DATA, não mais "a que estiver ativa". Fora de qualquer intervalo
-- o carimbo fica nulo de propósito: a rodada continua no histórico completo.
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
  v_season_id := season_id_for_date(v_pelada_id, (timezone('America/Recife', now()))::date);
  insert into pelada_history (pelada_id, event_id, season_id, started_at, finished_at, matches_count, voting_closes_at) values (v_pelada_id, p_event_id, v_season_id, v_started_at, now(), coalesce(v_matches_played, 0), now()) returning id into v_history_id;
  insert into pelada_history_participants (history_id, member_id, name, gols_dia, assistencias_dia, faltas_dia, desarmes_dia, defesas_dificeis_dia, vitorias_dia, empates_dia, derrotas_dia, games_played)
  select v_history_id, m.id, m.name, ep.gols_dia, ep.assistencias_dia, ep.faltas_dia, ep.desarmes_dia, ep.defesas_dificeis_dia, ep.vitorias_dia, ep.empates_dia, ep.derrotas_dia, coalesce(ep.games_played, 0) from event_participants ep join members m on m.id = ep.member_id where ep.event_id = p_event_id and ep.presente = true;
  select count(*) into v_eligible_voters from pelada_history_participants hp join members m on m.id = hp.member_id where hp.history_id = v_history_id and m.user_id is not null;
  if v_eligible_voters >= 2 then update pelada_history set voting_closes_at = now() + (p_voting_window_hours || ' hours')::interval where id = v_history_id; end if;
  return v_history_id;
end;
$function$;

-- ---------------------------------------------------------------------------
-- Permissões (auditoria de 2026-08-12: nada de PUBLIC/anon em security definer)
-- ---------------------------------------------------------------------------

revoke all on function pelada_stat_totals(uuid, uuid, date, date) from public;
revoke all on function season_id_for_date(uuid, date) from public;
revoke all on function pelada_season_ranking(uuid, uuid, date, date) from public;
revoke all on function pelada_season_summary(uuid) from public;
revoke all on function upsert_pelada_season(uuid, text, date, date, uuid) from public;
revoke all on function plan_pelada_seasons(uuid, jsonb) from public;
revoke all on function restamp_pelada_history(uuid) from public;
revoke all on function assert_season_range_free() from public;

grant execute on function pelada_season_ranking(uuid, uuid, date, date) to authenticated;
grant execute on function pelada_season_summary(uuid) to authenticated;
grant execute on function upsert_pelada_season(uuid, text, date, date, uuid) to authenticated;
grant execute on function plan_pelada_seasons(uuid, jsonb) to authenticated;
grant execute on function restamp_pelada_history(uuid) to authenticated;

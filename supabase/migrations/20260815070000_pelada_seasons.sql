-- Explicit, organizer-managed seasons. A season is never auto-rotated: the
-- diretoria decides when to close one and create the next.
create table if not exists pelada_seasons (
  id uuid primary key default gen_random_uuid(),
  pelada_id uuid not null references peladas(id) on delete cascade,
  name text not null check (char_length(trim(name)) between 1 and 80),
  starts_on date not null default current_date,
  ended_at timestamptz,
  status text not null default 'active' check (status in ('active', 'finished')),
  summary jsonb,
  created_at timestamptz not null default now(),
  unique (pelada_id, name)
);

create unique index if not exists one_active_season_per_pelada
  on pelada_seasons (pelada_id) where status = 'active';
create index if not exists pelada_seasons_pelada_id_idx on pelada_seasons (pelada_id, starts_on desc);

alter table pelada_seasons enable row level security;
create policy "read pelada seasons" on pelada_seasons for select
  using (is_pelada_organizer(pelada_id) or is_pelada_member(pelada_id));

alter table pelada_history add column if not exists season_id uuid references pelada_seasons(id) on delete set null;
create index if not exists pelada_history_season_id_idx on pelada_history(season_id);

create or replace function create_pelada_season(p_pelada_id uuid, p_name text, p_starts_on date default current_date)
returns pelada_seasons
language plpgsql security definer set search_path = public as $$
declare v_season pelada_seasons;
begin
  if not is_pelada_organizer(p_pelada_id) then raise exception 'apenas diretoria pode criar temporada'; end if;
  if exists (select 1 from pelada_seasons where pelada_id = p_pelada_id and status = 'active') then
    raise exception 'encerre a temporada ativa antes de criar outra';
  end if;
  insert into pelada_seasons (pelada_id, name, starts_on)
  values (p_pelada_id, trim(p_name), coalesce(p_starts_on, current_date))
  returning * into v_season;
  return v_season;
end;
$$;

create or replace function finish_pelada_season(p_season_id uuid)
returns pelada_seasons
language plpgsql security definer set search_path = public as $$
declare v_season pelada_seasons;
declare v_summary jsonb;
begin
  select * into v_season from pelada_seasons where id = p_season_id for update;
  if v_season.id is null then raise exception 'temporada não encontrada'; end if;
  if not is_pelada_organizer(v_season.pelada_id) then raise exception 'apenas diretoria pode encerrar temporada'; end if;
  if v_season.status <> 'active' then raise exception 'esta temporada já foi encerrada'; end if;

  select jsonb_build_object(
    'rounds', (select count(*) from pelada_history where season_id = v_season.id),
    'matches', (select coalesce(sum(matches_count), 0) from pelada_history where season_id = v_season.id),
    'players', (select count(distinct hp.member_id) from pelada_history h join pelada_history_participants hp on hp.history_id = h.id where h.season_id = v_season.id),
    'goals', (select coalesce(sum(hp.gols_dia), 0) from pelada_history h join pelada_history_participants hp on hp.history_id = h.id where h.season_id = v_season.id),
    'leaders', coalesce((
      select jsonb_agg(jsonb_build_object('memberId', ranked.member_id, 'name', ranked.name, 'gols', ranked.gols, 'assistencias', ranked.assistencias, 'desarmes', ranked.desarmes, 'defesasDificeis', ranked.defesas_dificeis, 'faltas', ranked.faltas, 'jogos', ranked.jogos)
        order by ranked.gols desc, ranked.assistencias desc, ranked.desarmes desc, ranked.defesas_dificeis desc)
      from (
        select hp.member_id, max(hp.name) as name, sum(hp.gols_dia) as gols, sum(hp.assistencias_dia) as assistencias, sum(hp.desarmes_dia) as desarmes, sum(hp.defesas_dificeis_dia) as defesas_dificeis, sum(hp.faltas_dia) as faltas, sum(hp.games_played) as jogos
        from pelada_history h join pelada_history_participants hp on hp.history_id = h.id
        where h.season_id = v_season.id group by hp.member_id
        order by sum(hp.gols_dia) desc, sum(hp.assistencias_dia) desc, sum(hp.desarmes_dia) desc, sum(hp.defesas_dificeis_dia) desc limit 3
      ) ranked
    ), '[]'::jsonb)
  ) into v_summary;

  update pelada_seasons set status = 'finished', ended_at = now(), summary = v_summary where id = v_season.id returning * into v_season;
  return v_season;
end;
$$;

-- Stamp each finalized round with the active season. Older history intentionally
-- stays unassigned: it remains available under "Todo o histórico".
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
  select id into v_season_id from pelada_seasons where pelada_id = v_pelada_id and status = 'active';
  insert into pelada_history (pelada_id, event_id, season_id, started_at, finished_at, matches_count, voting_closes_at) values (v_pelada_id, p_event_id, v_season_id, v_started_at, now(), coalesce(v_matches_played, 0), now()) returning id into v_history_id;
  insert into pelada_history_participants (history_id, member_id, name, gols_dia, assistencias_dia, faltas_dia, desarmes_dia, defesas_dificeis_dia, vitorias_dia, empates_dia, derrotas_dia, games_played)
  select v_history_id, m.id, m.name, ep.gols_dia, ep.assistencias_dia, ep.faltas_dia, ep.desarmes_dia, ep.defesas_dificeis_dia, ep.vitorias_dia, ep.empates_dia, ep.derrotas_dia, coalesce(ep.games_played, 0) from event_participants ep join members m on m.id = ep.member_id where ep.event_id = p_event_id and ep.presente = true;
  select count(*) into v_eligible_voters from pelada_history_participants hp join members m on m.id = hp.member_id where hp.history_id = v_history_id and m.user_id is not null;
  if v_eligible_voters >= 2 then update pelada_history set voting_closes_at = now() + (p_voting_window_hours || ' hours')::interval where id = v_history_id; end if;
  return v_history_id;
end;
$function$;

revoke all on function create_pelada_season(uuid, text, date) from public;
revoke all on function finish_pelada_season(uuid) from public;
grant execute on function create_pelada_season(uuid, text, date) to authenticated;
grant execute on function finish_pelada_season(uuid) to authenticated;

-- ============================================================================
-- M2.5 Pelada History + Anonymous Star Voting — DRAFT, NOT YET APPLIED.
-- The `DRAFT_` filename prefix makes `supabase db push` SKIP this file (same
-- convention used for the M2.1 membership draft). To go live: review with the
-- user, rename to a real timestamp (e.g. 20260721000000_history_voting.sql),
-- then `supabase db push`.
--
-- Security-critical piece: pelada_votes has ZERO select policy, by design —
-- see the "anonymity boundary" comment below before touching this file.
-- Spec/design: .specs/features/m2.5-history-voting/{spec,design}.md
-- ============================================================================

-- Day-scoped tallies (reset per event automatically — event_participants rows
-- are always created fresh per event). The per-match event log is discarded
-- every match (see RECORD_RESULT), so these accumulate live and cannot be
-- reconstructed after the fact at finalize time.
alter table events add column if not exists match_day_started_at timestamptz;
alter table events add column if not exists matches_played integer not null default 0;

alter table event_participants add column if not exists gols_dia integer not null default 0;
alter table event_participants add column if not exists assistencias_dia integer not null default 0;
alter table event_participants add column if not exists faltas_dia integer not null default 0;

-- Immutable archive -----------------------------------------------------------

create table if not exists pelada_history (
  id uuid primary key default gen_random_uuid(),
  pelada_id uuid not null references peladas(id) on delete cascade,
  event_id uuid references events(id) on delete set null,
  started_at timestamptz,
  finished_at timestamptz not null default now(),
  matches_count integer not null default 0,
  voting_closes_at timestamptz not null,
  created_at timestamptz not null default now()
);

create table if not exists pelada_history_participants (
  id uuid primary key default gen_random_uuid(),
  history_id uuid not null references pelada_history(id) on delete cascade,
  -- set null, not cascade: history must survive the member being later removed.
  member_id uuid references members(id) on delete set null,
  name text not null,
  gols_dia integer not null default 0,
  assistencias_dia integer not null default 0,
  faltas_dia integer not null default 0,
  unique (history_id, member_id)
);

create index if not exists pelada_history_pelada_id_idx on pelada_history(pelada_id);
create index if not exists pelada_history_participants_history_id_idx
  on pelada_history_participants(history_id);

alter table pelada_history enable row level security;
alter table pelada_history_participants enable row level security;

create policy "read pelada history" on pelada_history for select
  using (is_pelada_organizer(pelada_id) or is_pelada_member(pelada_id));
create policy "read pelada history participants" on pelada_history_participants for select
  using (exists (
    select 1 from pelada_history h where h.id = history_id
      and (is_pelada_organizer(h.pelada_id) or is_pelada_member(h.pelada_id))
  ));
-- No insert/update/delete policy on either table for authenticated/anon — the
-- only writer is archive_pelada_history, a security definer function owned by
-- the migration role (bypasses RLS), same as set_my_status's existing pattern.

-- Anonymous voting -------------------------------------------------------------

create table if not exists pelada_votes (
  id uuid primary key default gen_random_uuid(),
  history_id uuid not null references pelada_history(id) on delete cascade,
  voter_member_id uuid not null references members(id) on delete cascade,
  ratee_member_id uuid not null references members(id) on delete cascade,
  stars integer not null check (stars between 1 and 5),
  created_at timestamptz not null default now(),
  unique (history_id, voter_member_id, ratee_member_id)
);

alter table pelada_votes enable row level security;
-- Anonymity boundary: deliberately NO select policy of any kind on this table.
-- With RLS enabled and zero SELECT policies, every role — including the
-- pelada's own dono querying via PostgREST as `authenticated` — gets zero rows
-- back on a direct `select`, full stop. The client never queries this table
-- directly anyway (only submit_vote writes to it); the only read surface is
-- the aggregate view below, which never carries a voter identity.
-- No insert/update/delete policy either — submit_vote (security definer,
-- owned by the migration role) is the only writer, same bypass-RLS pattern.

-- pelada_vote_averages is created by the migration role (table owner), so it
-- can read pelada_votes to aggregate even though RLS blocks every other
-- reader — but because the view itself bypasses RLS by virtue of ownership,
-- its own defining query must do the membership check explicitly (it cannot
-- rely on the RLS of the tables it selects from).
create or replace view pelada_vote_averages as
  select v.history_id, v.ratee_member_id,
         avg(v.stars)::numeric(10, 2) as avg_stars,
         count(*) as vote_count
  from pelada_votes v
  where exists (
    select 1 from pelada_history h
    where h.id = v.history_id
      and (is_pelada_organizer(h.pelada_id) or is_pelada_member(h.pelada_id))
  )
  group by v.history_id, v.ratee_member_id;

grant select on pelada_vote_averages to authenticated;

-- RPCs --------------------------------------------------------------------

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

  if v_pelada_id is null then
    raise exception 'evento não encontrado';
  end if;
  if not is_pelada_organizer(v_pelada_id) then
    raise exception 'apenas diretoria pode finalizar a pelada';
  end if;

  insert into pelada_history (pelada_id, event_id, started_at, finished_at, matches_count, voting_closes_at)
  values (v_pelada_id, p_event_id, v_started_at, now(), coalesce(v_matches_played, 0), now())
  returning id into v_history_id;

  insert into pelada_history_participants (history_id, member_id, name, gols_dia, assistencias_dia, faltas_dia)
  select v_history_id, m.id, m.name, ep.gols_dia, ep.assistencias_dia, ep.faltas_dia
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
  -- else: voting_closes_at stays at now() — closed immediately, no voting step.

  return v_history_id;
end;
$$;

revoke all on function archive_pelada_history(uuid, integer) from public;
grant execute on function archive_pelada_history(uuid, integer) to authenticated;

create or replace function submit_vote(
  p_history_id uuid,
  p_ratee_member_id uuid,
  p_stars integer
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_pelada_id uuid;
  v_voter_member_id uuid;
  v_voting_closes_at timestamptz;
begin
  if p_stars < 1 or p_stars > 5 then
    raise exception 'nota inválida';
  end if;
  if p_ratee_member_id is null then
    raise exception 'jogador avaliado inválido';
  end if;

  select pelada_id, voting_closes_at into v_pelada_id, v_voting_closes_at
    from pelada_history where id = p_history_id;
  if v_pelada_id is null then
    raise exception 'histórico não encontrado';
  end if;
  if now() > v_voting_closes_at then
    raise exception 'janela de votação encerrada';
  end if;

  select m.id into v_voter_member_id
    from members m where m.pelada_id = v_pelada_id and m.user_id = auth.uid();
  if v_voter_member_id is null then
    raise exception 'você não é membro desta pelada';
  end if;
  if v_voter_member_id = p_ratee_member_id then
    raise exception 'não é possível se auto-avaliar';
  end if;

  if not exists (
    select 1 from pelada_history_participants
    where history_id = p_history_id and member_id = v_voter_member_id
  ) then
    raise exception 'você não jogou nesta pelada';
  end if;
  if not exists (
    select 1 from pelada_history_participants
    where history_id = p_history_id and member_id = p_ratee_member_id
  ) then
    raise exception 'jogador avaliado não jogou nesta pelada';
  end if;

  insert into pelada_votes (history_id, voter_member_id, ratee_member_id, stars)
  values (p_history_id, v_voter_member_id, p_ratee_member_id, p_stars)
  on conflict (history_id, voter_member_id, ratee_member_id) do update
    set stars = excluded.stars;
end;
$$;

revoke all on function submit_vote(uuid, uuid, integer) from public;
grant execute on function submit_vote(uuid, uuid, integer) to authenticated;

-- Pelada Manager initial schema: events + players
-- Single-organizer app, no per-user auth in v1 — anon key has full CRUD via RLS policies below.

create table if not exists events (
  id uuid primary key default gen_random_uuid(),
  date text not null,
  local text not null,
  valor numeric not null default 0,
  roster_closed boolean not null default false,
  team_size integer,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists players (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references events(id) on delete cascade,
  name text not null,
  status text not null default 'confirmado' check (status in ('confirmado', 'pago', 'desistiu')),
  presente boolean not null default false,
  pinned boolean not null default false,
  team_id text check (team_id in ('A', 'B') or team_id is null),
  queue_position integer,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists match_results (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references events(id) on delete cascade,
  winner_team_id text not null check (winner_team_id in ('A', 'B')),
  created_at timestamptz not null default now()
);

create index if not exists players_event_id_idx on players(event_id);
create index if not exists match_results_event_id_idx on match_results(event_id);

alter table events enable row level security;
alter table players enable row level security;
alter table match_results enable row level security;

-- Single-organizer tool, no multi-tenant auth in v1: anon key gets full CRUD.
-- Revisit before any public/shared deployment.
create policy "anon full access events" on events for all using (true) with check (true);
create policy "anon full access players" on players for all using (true) with check (true);
create policy "anon full access match_results" on match_results for all using (true) with check (true);

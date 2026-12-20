-- Restructure: "pelada" is the persistent organização; members belong to it and
-- persist across events. Events hold per-event participant status instead of
-- embedding player identity+name directly.

create table if not exists peladas (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  created_at timestamptz not null default now()
);

create table if not exists members (
  id uuid primary key default gen_random_uuid(),
  pelada_id uuid not null references peladas(id) on delete cascade,
  name text not null,
  created_at timestamptz not null default now(),
  unique (pelada_id, name)
);

alter table events add column if not exists pelada_id uuid references peladas(id) on delete cascade;

-- Replace the old players table (event + embedded name) with event_participants
-- (event + member reference + status). Old `players` rows predate this model and
-- carry no pelada/member linkage, so they are dropped rather than migrated.
drop table if exists players;

create table if not exists event_participants (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references events(id) on delete cascade,
  member_id uuid not null references members(id) on delete cascade,
  status text not null default 'confirmou' check (status in ('confirmou', 'confirmado', 'desistiu')),
  presente boolean not null default false,
  pinned boolean not null default false,
  team_id text check (team_id in ('A', 'B') or team_id is null),
  queue_position integer,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (event_id, member_id)
);

create index if not exists members_pelada_id_idx on members(pelada_id);
create index if not exists events_pelada_id_idx on events(pelada_id);
create index if not exists event_participants_event_id_idx on event_participants(event_id);
create index if not exists event_participants_member_id_idx on event_participants(member_id);

alter table peladas enable row level security;
alter table members enable row level security;
alter table event_participants enable row level security;

-- Single-organizer tool, no multi-tenant auth in v1: anon key gets full CRUD.
create policy "anon full access peladas" on peladas for all using (true) with check (true);
create policy "anon full access members" on members for all using (true) with check (true);
create policy "anon full access event_participants" on event_participants for all using (true) with check (true);

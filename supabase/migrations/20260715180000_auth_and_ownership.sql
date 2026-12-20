-- Real accounts: each pelada belongs to an owner (auth.users), plus optional
-- co-owners ("diretoria") who get full management rights on that pelada.

create table if not exists profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  username text not null unique,
  created_at timestamptz not null default now()
);

alter table peladas add column if not exists owner_id uuid references auth.users(id) on delete cascade;

create table if not exists pelada_organizers (
  id uuid primary key default gen_random_uuid(),
  pelada_id uuid not null references peladas(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  unique (pelada_id, user_id)
);

create or replace function is_pelada_organizer(p_pelada_id uuid)
returns boolean
language sql
security definer
stable
as $$
  select exists (
    select 1 from peladas where id = p_pelada_id and owner_id = auth.uid()
  ) or exists (
    select 1 from pelada_organizers where pelada_id = p_pelada_id and user_id = auth.uid()
  );
$$;

alter table profiles enable row level security;
alter table pelada_organizers enable row level security;

create policy "anyone authenticated can read profiles" on profiles
  for select using (auth.uid() is not null);
create policy "user manages own profile" on profiles
  for insert with check (id = auth.uid());
create policy "user updates own profile" on profiles
  for update using (id = auth.uid());

create policy "organizers view directoria" on pelada_organizers
  for select using (is_pelada_organizer(pelada_id));
create policy "owner adds directoria" on pelada_organizers
  for insert with check (exists (select 1 from peladas where id = pelada_id and owner_id = auth.uid()));
create policy "owner removes directoria" on pelada_organizers
  for delete using (exists (select 1 from peladas where id = pelada_id and owner_id = auth.uid()));

-- Replace the old fully-permissive policies with ones scoped to pelada organizers.
drop policy if exists "anon full access peladas" on peladas;
drop policy if exists "anon full access members" on members;
drop policy if exists "anon full access event_participants" on event_participants;
drop policy if exists "anon full access events" on events;

create policy "select own peladas" on peladas for select using (is_pelada_organizer(id));
create policy "insert own pelada" on peladas for insert with check (owner_id = auth.uid());
create policy "update own peladas" on peladas for update using (is_pelada_organizer(id)) with check (is_pelada_organizer(id));
create policy "delete own peladas" on peladas for delete using (is_pelada_organizer(id));

create policy "org manage members" on members for all
  using (is_pelada_organizer(pelada_id)) with check (is_pelada_organizer(pelada_id));

create policy "org manage events" on events for all
  using (is_pelada_organizer(pelada_id)) with check (is_pelada_organizer(pelada_id));

create policy "org manage event_participants" on event_participants for all
  using (exists (select 1 from events e where e.id = event_participants.event_id and is_pelada_organizer(e.pelada_id)))
  with check (exists (select 1 from events e where e.id = event_participants.event_id and is_pelada_organizer(e.pelada_id)));

-- Invite-by-code: owner generates/rotates a short code; anyone logged in who
-- knows the code can join the "diretoria" (co-owners) via the RPC below,
-- which runs with elevated privileges so it can bypass the owner-only insert
-- policy on pelada_organizers — the code itself is the authorization check.
alter table peladas add column if not exists invite_code text unique;

create or replace function join_pelada_by_code(p_code text)
returns peladas
language plpgsql
security definer
set search_path = public
as $$
declare
  target peladas;
begin
  select * into target from peladas where invite_code = p_code;
  if target.id is null then
    raise exception 'Código de convite inválido';
  end if;
  insert into pelada_organizers (pelada_id, user_id)
  values (target.id, auth.uid())
  on conflict (pelada_id, user_id) do nothing;
  return target;
end;
$$;

revoke all on function join_pelada_by_code(text) from public;
grant execute on function join_pelada_by_code(text) to authenticated;

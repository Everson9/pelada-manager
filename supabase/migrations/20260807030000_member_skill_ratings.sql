create table if not exists member_skill_ratings (
  pelada_id uuid not null references peladas(id) on delete cascade,
  member_id uuid not null references members(id) on delete cascade,
  stars smallint not null check (stars between 1 and 10),
  updated_by uuid not null references auth.users(id),
  updated_at timestamptz not null default now(),
  primary key (pelada_id, member_id)
);
alter table member_skill_ratings enable row level security;
create policy "members read skill ratings" on member_skill_ratings for select
  using (exists (select 1 from members m where m.id = member_id and m.user_id = auth.uid()));
create policy "organizers manage skill ratings" on member_skill_ratings for all
  using (is_pelada_organizer(pelada_id)) with check (is_pelada_organizer(pelada_id));

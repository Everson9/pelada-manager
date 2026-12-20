-- Supabase Advisor: Multiple Permissive Policies
--
-- A FOR ALL policy also applies to SELECT. Split the organizer write policies
-- into INSERT/UPDATE/DELETE so the member-facing SELECT policy remains the
-- single read rule. Each predicate is preserved verbatim.

drop policy if exists "org write members" on public.members;
create policy "org insert members" on public.members for insert
  with check (is_pelada_organizer(pelada_id));
create policy "org update members" on public.members for update
  using (is_pelada_organizer(pelada_id)) with check (is_pelada_organizer(pelada_id));
create policy "org delete members" on public.members for delete
  using (is_pelada_organizer(pelada_id));

drop policy if exists "org write events" on public.events;
create policy "org insert events" on public.events for insert
  with check (is_pelada_organizer(pelada_id));
create policy "org update events" on public.events for update
  using (is_pelada_organizer(pelada_id)) with check (is_pelada_organizer(pelada_id));
create policy "org delete events" on public.events for delete
  using (is_pelada_organizer(pelada_id));

drop policy if exists "org write participants" on public.event_participants;
create policy "org insert participants" on public.event_participants for insert
  with check (exists (
    select 1 from events e where e.id = event_id and is_pelada_organizer(e.pelada_id)
  ));
create policy "org update participants" on public.event_participants for update
  using (exists (
    select 1 from events e where e.id = event_id and is_pelada_organizer(e.pelada_id)
  )) with check (exists (
    select 1 from events e where e.id = event_id and is_pelada_organizer(e.pelada_id)
  ));
create policy "org delete participants" on public.event_participants for delete
  using (exists (
    select 1 from events e where e.id = event_id and is_pelada_organizer(e.pelada_id)
  ));

drop policy if exists "organizers manage monthly payments" on public.mensalista_pagamentos;
create policy "organizers insert monthly payments" on public.mensalista_pagamentos for insert
  with check (is_pelada_organizer(pelada_id));
create policy "organizers update monthly payments" on public.mensalista_pagamentos for update
  using (is_pelada_organizer(pelada_id)) with check (is_pelada_organizer(pelada_id));
create policy "organizers delete monthly payments" on public.mensalista_pagamentos for delete
  using (is_pelada_organizer(pelada_id));

drop policy if exists "organizers manage diarista payments" on public.diarista_pagamentos;
create policy "organizers insert diarista payments" on public.diarista_pagamentos for insert
  with check (is_pelada_organizer(pelada_id));
create policy "organizers update diarista payments" on public.diarista_pagamentos for update
  using (is_pelada_organizer(pelada_id)) with check (is_pelada_organizer(pelada_id));
create policy "organizers delete diarista payments" on public.diarista_pagamentos for delete
  using (is_pelada_organizer(pelada_id));

drop policy if exists "organizers manage skill ratings" on public.member_skill_ratings;
create policy "organizers insert skill ratings" on public.member_skill_ratings for insert
  with check (is_pelada_organizer(pelada_id));
create policy "organizers update skill ratings" on public.member_skill_ratings for update
  using (is_pelada_organizer(pelada_id)) with check (is_pelada_organizer(pelada_id));
create policy "organizers delete skill ratings" on public.member_skill_ratings for delete
  using (is_pelada_organizer(pelada_id));

drop policy if exists "organizers write pelada posts" on public.pelada_posts;
create policy "organizers insert pelada posts" on public.pelada_posts for insert
  with check (is_pelada_organizer(pelada_id));
create policy "organizers update pelada posts" on public.pelada_posts for update
  using (is_pelada_organizer(pelada_id)) with check (is_pelada_organizer(pelada_id));
create policy "organizers delete pelada posts" on public.pelada_posts for delete
  using (is_pelada_organizer(pelada_id));

drop policy if exists "member reads own subscription" on public.subscriptions;
drop policy if exists "pelada members read pelada subscription" on public.subscriptions;
create policy "read accessible subscriptions" on public.subscriptions for select
  using (
    (scope = 'member' and scope_id = (select auth.uid()))
    or (
      scope = 'pelada'
      and (is_pelada_member(scope_id) or is_pelada_organizer(scope_id))
    )
  );

-- 20260812223000 split "organizers manage monthly/diarista payments" (FOR ALL,
-- which also covers SELECT) into insert/update/delete only, on the wrong
-- assumption that the existing "members read own ..." SELECT policy was the
-- single read rule everyone needed. It isn't — that policy only lets a member
-- read their OWN payment row. The diretoria couldn't read any OTHER member's
-- row anymore: "dar baixa" would write successfully but the follow-up SELECT
-- that refreshes the UI came back empty, so the screen looked like nothing
-- happened. Add the missing organizer SELECT policy back on both tables.
create policy "organizers read monthly payments" on public.mensalista_pagamentos for select
  using (is_pelada_organizer(pelada_id));

create policy "organizers read diarista payments" on public.diarista_pagamentos for select
  using (is_pelada_organizer(pelada_id));

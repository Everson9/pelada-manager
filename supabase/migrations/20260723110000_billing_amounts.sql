alter table peladas add column if not exists mensalista_valor numeric check (mensalista_valor >= 0);
alter table peladas add column if not exists diarista_valor numeric check (diarista_valor >= 0);

alter table members add column if not exists mensalista_suspenso boolean not null default false;

create table if not exists diarista_pagamentos (
  id uuid primary key default gen_random_uuid(),
  pelada_id uuid not null references peladas(id) on delete cascade,
  event_id uuid not null references events(id) on delete cascade,
  member_id uuid not null references members(id) on delete cascade,
  valor numeric check (valor >= 0),
  pago_em timestamptz,
  created_at timestamptz not null default now(),
  unique (event_id, member_id)
);
alter table diarista_pagamentos enable row level security;
create policy "organizers manage diarista payments" on diarista_pagamentos for all using (is_pelada_organizer(pelada_id)) with check (is_pelada_organizer(pelada_id));
create policy "members read own diarista payments" on diarista_pagamentos for select using (exists (select 1 from members m where m.id = member_id and m.user_id = auth.uid()));

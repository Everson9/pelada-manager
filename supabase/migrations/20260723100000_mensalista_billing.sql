-- Monthly billing is independent from each round's diarista payment.
alter table peladas add column if not exists mensalista_vencimento_dia int
  check (mensalista_vencimento_dia between 1 and 31);

create table if not exists mensalista_pagamentos (
  id uuid primary key default gen_random_uuid(),
  pelada_id uuid not null references peladas(id) on delete cascade,
  member_id uuid not null references members(id) on delete cascade,
  competencia date not null,
  pago_em timestamptz,
  created_at timestamptz not null default now(),
  unique (member_id, competencia)
);

alter table mensalista_pagamentos enable row level security;
create policy "organizers manage monthly payments" on mensalista_pagamentos for all
  using (is_pelada_organizer(pelada_id)) with check (is_pelada_organizer(pelada_id));
create policy "members read own monthly payments" on mensalista_pagamentos for select
  using (exists (select 1 from members m where m.id = member_id and m.user_id = auth.uid()));

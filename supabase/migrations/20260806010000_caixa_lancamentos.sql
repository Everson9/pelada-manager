-- Caixa: manual cash ledger (entradas/saídas) for the Financeiro screen's
-- "Caixa" tab. Independent from mensalista_pagamentos/diarista_pagamentos
-- (those already feed "Resumo" as automatic entradas) — this table only
-- holds what the diretoria types in by hand (compra de material, aluguel de
-- quadra, patrocínio, etc).

create table if not exists caixa_lancamentos (
  id uuid primary key default gen_random_uuid(),
  pelada_id uuid not null references peladas(id) on delete cascade,
  tipo text not null check (tipo in ('entrada', 'saida')),
  descricao text not null,
  valor numeric(10, 2) not null check (valor > 0),
  data date not null default current_date,
  criado_por uuid references members(id) on delete set null,
  created_at timestamptz not null default now()
);

create index if not exists caixa_lancamentos_pelada_idx on caixa_lancamentos (pelada_id, data desc);

alter table caixa_lancamentos enable row level security;
create policy "organizers manage caixa lancamentos" on caixa_lancamentos for all
  using (is_pelada_organizer(pelada_id)) with check (is_pelada_organizer(pelada_id));

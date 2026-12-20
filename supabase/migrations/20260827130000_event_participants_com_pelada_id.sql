-- `event_participants` passa a decidir a leitura pela própria linha.
--
-- Spec: `.specs/features/event-participants-pelada-id/spec.md` (EPP-01 a EPP-03).
--
-- Ela é a única das seis tabelas sincronizadas cuja política de leitura não
-- olha para si mesma: sem `pelada_id`, ela precisa consultar `events` a cada
-- avaliação.
--
--   exists (select 1 from events e
--           where e.id = event_participants.event_id
--             and (is_pelada_organizer(e.pelada_id) or is_pelada_member(e.pelada_id)))
--
-- Isso custa duas vezes. Primeiro no realtime: `postgres_changes` avalia a
-- política de leitura POR ASSINANTE, a cada mudança — numa pelada com oito
-- aparelhos abertos, um check-in dispara oito avaliações, cada uma com o
-- subselect mais duas funções de autorização. As outras cinco tabelas fazem
-- uma comparação de coluna. Segundo na dúvida que sobrou sobre o check-in que
-- não chega ao vivo: se a política falha ou expira na avaliação por assinante,
-- o Supabase simplesmente não entrega a linha — sem erro, sem rastro.
--
-- Nada aqui prova que essa é a causa do sintoma de 25/08 (o suspeito nº1,
-- corrigido em 27/08, era o canal reaproveitado no `AppStateContext`). O custo
-- de realtime existe e é mensurável independentemente disso.

-- ---------------------------------------------------------------------------
-- EPP-01 — coluna mantida por gatilho, nunca pelo cliente.
--
-- Dado derivado escrito pelo cliente é dado que diverge. A fonte da verdade
-- continua sendo `events.pelada_id`; esta coluna é uma cópia que o banco
-- mantém sozinho. `sync.ts` não muda e não manda essa coluna.
alter table event_participants
  add column if not exists pelada_id uuid references peladas(id) on delete cascade;

create or replace function trg_event_participants_preenche_pelada_id()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  select e.pelada_id into new.pelada_id from events e where e.id = new.event_id;
  return new;
end;
$$;

drop trigger if exists event_participants_preenche_pelada_id on event_participants;
create trigger event_participants_preenche_pelada_id
  before insert or update of event_id on event_participants
  for each row execute function trg_event_participants_preenche_pelada_id();

-- ---------------------------------------------------------------------------
-- EPP-03 — backfill primeiro, `not null` depois.
--
-- A ordem importa: `not null` antes do backfill quebra a migration. Depois
-- dele, é a garantia de que nenhum caminho de escrita esqueceu a coluna.
update event_participants ep
   set pelada_id = e.pelada_id
  from events e
 where e.id = ep.event_id
   and ep.pelada_id is distinct from e.pelada_id;

alter table event_participants
  alter column pelada_id set not null;

create index if not exists event_participants_pelada_id_idx
  on event_participants (pelada_id);

-- ---------------------------------------------------------------------------
-- EPP-02 — a política de leitura vira uma comparação de coluna.
--
-- Só a de LEITURA. As de escrita têm o mesmo subselect e poderiam mudar junto,
-- mas elas rodam uma vez por escrita, não uma vez por assinante por mudança —
-- o ganho seria zero e o risco não. Uma coisa de cada vez é o que permite
-- saber qual delas fez efeito.
drop policy if exists "read participants" on event_participants;
create policy "read participants" on event_participants for select
  using (is_pelada_organizer(pelada_id) or is_pelada_member(pelada_id));

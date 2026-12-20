-- Sorteio: opt-in toggle so a mensalista who checked in by the pelada's
-- start time (event.hora) ranks ahead of diarista/convidado in the FIRST
-- draw of the day (both teams empty). A late mensalista loses the boost
-- and falls back to the normal fewest-games/chegou-primeiro queue. Purely
-- client-side logic (src/state/AppStateContext.tsx's priorityOrder) reads
-- this column — no RPC involved, same pattern as auto_encerramento_enabled.
alter table peladas add column if not exists sorteio_mensalista_prioridade boolean not null default false;

-- Optional explicit cutoff time for mensalista draw priority (aba Sorteio).
-- Null keeps the old behavior: fall back to the round's own `hora` (see
-- mensalistaBoostMemberIds in AppStateContext.tsx).
alter table public.peladas add column if not exists sorteio_mensalista_cutoff_hora text;

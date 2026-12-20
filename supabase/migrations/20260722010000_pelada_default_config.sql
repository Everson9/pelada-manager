-- Persistent default round config, editable from PeladaSettingsModal at any
-- time (not tied to a specific event). "Marcar pelada" prefills from these
-- instead of forcing the diretoria to retype hora/local/valor/capacidade
-- every week. Date is deliberately excluded — it changes every round and
-- already prefills from the previous event's literal date (roster.tsx).
alter table peladas add column if not exists default_hora text;
alter table peladas add column if not exists default_local text;
alter table peladas add column if not exists default_valor numeric;
alter table peladas add column if not exists default_capacidade integer;

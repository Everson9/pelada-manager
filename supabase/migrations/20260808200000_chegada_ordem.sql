-- Manual drag-to-reorder override for check-in arrival order. Independent of
-- chegou_em's timestamp — dono/diretoria can fix a wrong auto-order by hand.
alter table event_participants
  add column if not exists chegada_ordem integer;

-- The client's realtime subscription (AppStateContext.tsx) now filters
-- postgres_changes by pelada_id/event_id/history_id instead of listening to
-- the whole table (scale fix — previously every write anywhere on the
-- platform reloaded every connected client). Supabase Realtime evaluates
-- that filter against the row payload it receives from Postgres's logical
-- replication; with the default REPLICA IDENTITY (primary key only), a
-- DELETE's payload carries just `id`, so any filter on a non-PK column
-- (pelada_id, event_id, history_id) silently fails to match and the delete
-- never reaches other connected clients. FULL includes every column on
-- delete/update so the filters actually work for every operation type.
alter table members replica identity full;
alter table events replica identity full;
alter table event_participants replica identity full;
alter table pelada_history replica identity full;
alter table pelada_history_participants replica identity full;

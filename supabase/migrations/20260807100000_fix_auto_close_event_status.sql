-- Bug found testing auto-encerramento live: archive_pelada_history() creates
-- the pelada_history row but never touches events.status — the manual
-- "Finalizar Pelada" flow only ends up with status='finalizada' because the
-- CLIENT separately pushes that field as part of its normal state snapshot
-- right after calling the RPC. auto_close_peladas() has no client in the
-- loop (server calling server), so an auto-closed round stayed stuck at
-- status='em_jogo'/roster_closed=true forever — matchday screen never let
-- go, "Marcar pelada" for a new round stayed blocked. Reproduced live:
-- pelada_history row was created, events row still read status='em_jogo'
-- right after.
create or replace function auto_close_peladas()
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  r record;
begin
  for r in
    select e.id
      from events e
      join peladas p on p.id = e.pelada_id
     where e.status = 'em_jogo'
       and p.auto_encerramento_enabled
       and e.hora_fim is not null
       and timezone('America/Recife', now()) >= (to_date(e.date, 'DD/MM/YYYY') + e.hora_fim::time)
  loop
    begin
      perform archive_pelada_history(r.id);
      update events set status = 'finalizada', roster_closed = false, match_state = null
       where id = r.id;
    exception when others then
      raise warning 'auto_close_peladas failed for event %: %', r.id, sqlerrm;
    end;
  end loop;
end;
$$;

revoke all on function auto_close_peladas() from public;
revoke execute on function auto_close_peladas() from anon;
grant execute on function auto_close_peladas() to authenticated;

-- M2.3 follow-up: make the shared pelada state observable in real time.
-- RLS remains the authorization boundary for every subscribed row.
do $$
begin
  begin alter publication supabase_realtime add table peladas; exception when duplicate_object then null; end;
  begin alter publication supabase_realtime add table members; exception when duplicate_object then null; end;
  begin alter publication supabase_realtime add table events; exception when duplicate_object then null; end;
  begin alter publication supabase_realtime add table event_participants; exception when duplicate_object then null; end;
  begin alter publication supabase_realtime add table pelada_history; exception when duplicate_object then null; end;
  begin alter publication supabase_realtime add table pelada_history_participants; exception when duplicate_object then null; end;
end $$;

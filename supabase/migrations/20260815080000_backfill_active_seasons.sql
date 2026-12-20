-- Existing peladas must not open the new Ranking with an empty "Temporada
-- atual". Backfill their already-archived rounds into one active legacy season.
do $$
declare p record; v_season_id uuid;
begin
  for p in select id, name, created_at from peladas loop
    if not exists (select 1 from pelada_seasons where pelada_id = p.id) then
      insert into pelada_seasons (pelada_id, name, starts_on)
      values (p.id, 'Temporada atual', coalesce((select min(finished_at)::date from pelada_history where pelada_id = p.id), p.created_at::date))
      returning id into v_season_id;
      update pelada_history set season_id = v_season_id where pelada_id = p.id and season_id is null;
    end if;
  end loop;
end $$;

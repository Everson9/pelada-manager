-- member_skill_ratings.updated_at nunca mudava numa reclassificação — a
-- coluna só tem `default now()`, que vale apenas no INSERT. Achado durante o
-- UAT de 2026-08-15 (item 18 de STATE.md): filtrar por `updated_at` mostrava
-- "nenhuma escrita" logo depois de 9 notas terem sido alteradas de verdade.
-- Trigger cobre qualquer caminho de escrita (não só o upsert de
-- classificacao.tsx), diferente de só ajustar o payload do cliente.
create or replace function set_updated_at_now()
returns trigger language plpgsql as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists member_skill_ratings_touch_updated_at on member_skill_ratings;
create trigger member_skill_ratings_touch_updated_at
  before update on member_skill_ratings
  for each row execute function set_updated_at_now();

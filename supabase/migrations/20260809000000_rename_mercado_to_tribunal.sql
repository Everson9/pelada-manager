-- Rebrand: "Mercado das Notas" -> "Tribunal da Pelada" (user wants a name
-- that isn't shared with a competing app). Only touches user-facing
-- notification text — table/column/function names keep their original
-- "mercado" identifiers on purpose (renaming those is a much bigger,
-- separate migration with no user-visible benefit).

create or replace function trg_notify_on_round_finished()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor_user_id uuid;
  v_title text;
  v_body text;
  r record;
begin
  begin
    v_actor_user_id := auth.uid();
    v_title := 'Pelada finalizada';
    v_body := 'A rodada acabou — dá as notas no Tribunal da Pelada.';

    for r in select * from notif_recipients(new.pelada_id, coalesce(v_actor_user_id, '00000000-0000-0000-0000-000000000000'::uuid)) loop
      insert into notifications (user_id, pelada_id, event_id, type, title, body)
      values (r.user_id, new.pelada_id, new.event_id, 'round_finished', v_title, v_body);

      perform notif_fire_push(r.user_id, v_title, v_body);
    end loop;
  exception when others then
    raise warning 'trg_notify_on_round_finished failed: %', sqlerrm;
  end;
  return new;
end;
$$;

create or replace function check_mercado_results()
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  h record;
  v_title text;
  v_body text;
  r record;
begin
  for h in
    select id, pelada_id from pelada_history
     where results_notified_at is null and now() >= voting_closes_at
  loop
    v_title := 'Resultado do Tribunal da Pelada';
    v_body := 'A votação encerrou — confira quem foi o melhor (e o Bagre/Pereba) da rodada.';
    for r in select * from notif_recipients(h.pelada_id, '00000000-0000-0000-0000-000000000000'::uuid) loop
      insert into notifications (user_id, pelada_id, type, title, body)
      values (r.user_id, h.pelada_id, 'mercado_results', v_title, v_body);
      perform notif_fire_push(r.user_id, v_title, v_body);
    end loop;
    update pelada_history set results_notified_at = now() where id = h.id;
  end loop;
end;
$$;

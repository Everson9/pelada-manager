-- check_mercado_results() fired a generic "confira quem foi o melhor" body
-- for everyone once voting closed — user wants the actual round CHAMPION
-- (Tribunal score standings: vitória=3/empate=1/derrota=0, same ranking as
-- app/mercado/resumo.tsx) named directly in the push, e.g. "Pedro foi o
-- melhor da rodada!". The runner-up ("lanterna", last place in that same
-- standings) gets a badge in the UI only — no notification, per request.
create or replace function check_mercado_results()
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  h record;
  v_champion_name text;
  v_title text;
  v_body text;
  r record;
begin
  for h in
    select id, pelada_id from pelada_history
     where results_notified_at is null and now() >= voting_closes_at
  loop
    select phg.name into v_champion_name
      from pelada_history_participants phg
     where phg.history_id = h.id
       and (coalesce(phg.vitorias_dia, 0) + coalesce(phg.empates_dia, 0) + coalesce(phg.derrotas_dia, 0)) > 0
     order by (coalesce(phg.vitorias_dia, 0) * 3 + coalesce(phg.empates_dia, 0)) desc, phg.name asc
     limit 1;

    if v_champion_name is not null then
      v_title := 'Resultado do Tribunal da Pelada';
      v_body := v_champion_name || ' foi o melhor da rodada! Confira o Resumo no Tribunal da Pelada.';
    else
      v_title := 'Resultado do Tribunal da Pelada';
      v_body := 'A votação encerrou — confira quem foi o melhor (e o Bagre/Pereba) da rodada.';
    end if;

    for r in select * from notif_recipients(h.pelada_id, '00000000-0000-0000-0000-000000000000'::uuid) loop
      insert into notifications (user_id, pelada_id, type, title, body)
      values (r.user_id, h.pelada_id, 'mercado_results', v_title, v_body);
      perform notif_fire_push(r.user_id, v_title, v_body);
    end loop;
    update pelada_history set results_notified_at = now() where id = h.id;
  end loop;
end;
$$;

revoke all on function check_mercado_results() from public;
revoke execute on function check_mercado_results() from anon;
grant execute on function check_mercado_results() to authenticated;

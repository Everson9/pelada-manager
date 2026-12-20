-- The win/draw/loss points standings moved from Resumo to "Vencedores do
-- Dia" (app/mercado/vencedores.tsx) — Resumo is now the star-vote "nota"
-- list instead. Point the push body at the screen that actually shows the
-- champion now.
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
       and (
         coalesce(phg.vitorias_dia, 0) + coalesce(phg.empates_dia, 0) + coalesce(phg.derrotas_dia, 0)
         + coalesce(phg.gols_dia, 0) + coalesce(phg.assistencias_dia, 0)
         + coalesce(phg.desarmes_dia, 0) + coalesce(phg.defesas_dificeis_dia, 0)
       ) > 0
     order by (
         coalesce(phg.vitorias_dia, 0) * 3 + coalesce(phg.empates_dia, 0) * 1
         + coalesce(phg.gols_dia, 0) * 2 + coalesce(phg.assistencias_dia, 0) * 1
         + coalesce(phg.desarmes_dia, 0) * 1 + coalesce(phg.defesas_dificeis_dia, 0) * 1
       ) desc,
       phg.name asc
     limit 1;

    if v_champion_name is not null then
      v_title := 'Resultado do Tribunal da Pelada';
      v_body := v_champion_name || ' foi o melhor da rodada! Confira os Vencedores do Dia no Tribunal da Pelada.';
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

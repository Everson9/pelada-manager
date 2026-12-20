-- O push do resultado anunciava como "melhor da rodada" quem lidera a
-- PONTUAÇÃO DE AÇÕES (vitórias×3 + empates + gols×2 + assistências + desarmes
-- + defesas difíceis). Nota nenhuma entrava na conta.
--
-- Enquanto isso a tela chama de "MVP da rodada" quem tirou a melhor média de
-- estrelas. Dois vencedores diferentes, os dois chamados de "melhor" — e o
-- push, que é o que chega em todo mundo, anunciava justamente aquele que a
-- votação NÃO escolheu. Pego em campo em 27/08: o dono leu "Bruno foi o melhor
-- da rodada", olhou o ranking de notas e não entendeu.
--
-- Decisão do dono: anunciar os DOIS, cada um com o nome do que ele mede.
--
-- O MVP segue a mesma regra do `computeTitles` do app (`src/lib/history.ts`):
-- maior média entre quem tem pelo menos MIN_VOTES_FOR_TITLE = 3 votos, empate
-- desempatado pelo member_id, para os dois lados darem sempre o mesmo nome.
create or replace function check_mercado_results()
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  h record;
  v_champion_name text;
  v_mvp_name text;
  v_votos integer;
  v_title text;
  v_body text;
  r record;
begin
  for h in
    select id, pelada_id from pelada_history
     where results_notified_at is null and now() >= voting_closes_at
  loop
    select count(*) into v_votos from pelada_votes where history_id = h.id;

    -- Campeão de ações: os números da partida.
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

    -- MVP: o que a votação decidiu.
    select phg.name into v_mvp_name
      from pelada_vote_averages va
      join pelada_history_participants phg
        on phg.history_id = va.history_id and phg.member_id = va.ratee_member_id
     where va.history_id = h.id and va.vote_count >= 3
     order by va.avg_stars desc, va.ratee_member_id asc
     limit 1;

    v_title := 'Resultado do Tribunal da Pelada';
    if v_votos = 0 then
      -- Ninguém votou: não existe "melhor da rodada" pra anunciar. O que existe
      -- são os números da partida, e é pra eles que o texto aponta.
      v_body := 'A votação encerrou sem nenhuma nota. Os números da rodada estão nos Vencedores do Dia.';
    elsif v_mvp_name is not null and v_champion_name is not null and v_mvp_name <> v_champion_name then
      v_body := v_mvp_name || ' foi o melhor da rodada nas notas, e ' || v_champion_name
                || ' liderou em pontos. Confira os Vencedores do Dia.';
    elsif v_mvp_name is not null then
      v_body := v_mvp_name || ' foi o melhor da rodada nas notas! Confira os Vencedores do Dia.';
    elsif v_champion_name is not null then
      -- Houve voto, mas ninguém alcançou os 3 votos que um título exige. Então
      -- não há MVP para anunciar, e o texto não pode fingir que há.
      v_body := 'A votação encerrou sem votos suficientes pra eleger um MVP. ' || v_champion_name
                || ' liderou em pontos — confira os Vencedores do Dia.';
    else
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

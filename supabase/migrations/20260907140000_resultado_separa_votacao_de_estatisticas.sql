-- O resultado da rodada vira DOIS avisos: um da votação, um das estatísticas.
--
-- Pedido do dono (07/09/2026): a pelada tem duas pontuações que não se
-- conversam — a nota que a galera dá (Tribunal) e os pontos do que foi marcado
-- em campo. Elas já eram calculadas separado, mas chegavam ao jogador na mesma
-- frase ("X foi o melhor nas notas, e Y liderou em pontos"), e ninguém entendia
-- que são dois campeonatos diferentes acontecendo no mesmo jogo.
--
-- Agora saem dois avisos com título próprio. O tipo antigo `mercado_results`
-- CONTINUA válido: há linhas dele em produção e apagar tipo de linha viva é
-- quebrar o histórico de quem já recebeu.

alter table notifications drop constraint if exists notifications_type_check;
alter table notifications add constraint notifications_type_check check (
  type in (
    'confirmation', 'round_opened', 'round_cancelled', 'payment_reminder',
    'monthly_payment_open', 'monthly_due_reminder', 'monthly_payment_overdue',
    'round_finished', 'round_postponed', 'round_local_changed',
    'confirmation_deadline_reminder', 'arrival', 'payment_confirmed',
    'round_started', 'mural_post', 'birthday', 'mercado_results',
    'stat_contestation', 'payment_charge',
    'tribunal_review', 'tribunal_pending_contestations',
    'payment_registered',
    -- 07/09/2026: os dois lados do resultado, cada um com o seu aviso.
    'mercado_results_votacao', 'mercado_results_estatisticas'
  )
);

create or replace function check_mercado_results()
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  h record;
  v_champion_name text;
  v_champion_pts integer;
  v_mvp_name text;
  v_mvp_nota numeric;
  v_mvp_votos integer;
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

    -- Lado ESTATÍSTICAS: os números da partida. Mesma conta do
    -- `computeTribunalScore` do app (vitória 3, empate 1, gol 2,
    -- assistência/desarme/defesa difícil 1 cada).
    select phg.name,
           (coalesce(phg.vitorias_dia, 0) * 3 + coalesce(phg.empates_dia, 0) * 1
            + coalesce(phg.gols_dia, 0) * 2 + coalesce(phg.assistencias_dia, 0) * 1
            + coalesce(phg.desarmes_dia, 0) * 1 + coalesce(phg.defesas_dificeis_dia, 0) * 1)
      into v_champion_name, v_champion_pts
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

    -- Lado VOTAÇÃO: o que a galera decidiu. Mesma regra do app — mínimo de 3
    -- votos, maior média, empate desempatado por nome. Lido da tabela base, e
    -- não da view guardada, porque quem chama isto é o cron, sem sessão (a
    -- armadilha que deixou o anúncio mudo entre 22/08 e 28/08).
    select phg.name, round(va.avg_stars * 2, 2), va.vote_count
      into v_mvp_name, v_mvp_nota, v_mvp_votos
      from (
        select v.ratee_member_id,
               avg(v.stars)::numeric(10, 2) as avg_stars,
               count(*) as vote_count
          from pelada_votes v
         where v.history_id = h.id
         group by v.ratee_member_id
      ) va
      join pelada_history_participants phg
        on phg.history_id = h.id and phg.member_id = va.ratee_member_id
     where va.vote_count >= 3
     order by va.avg_stars desc, phg.name asc
     limit 1;

    -- 1) O aviso da VOTAÇÃO sai sempre: quem votou está esperando o resultado,
    --    e silêncio parece defeito.
    v_title := 'Melhor da rodada na votação';
    if v_mvp_name is not null then
      v_body := v_mvp_name || ' foi o mais bem votado da rodada: nota '
                || replace(trim(to_char(v_mvp_nota, 'FM990.00')), '.', ',')
                || ' em ' || v_mvp_votos || ' votos.';
    elsif v_votos = 0 then
      v_body := 'A votação encerrou sem nenhuma nota — ninguém votou nessa rodada.';
    else
      v_body := 'A votação encerrou sem ninguém atingir os 3 votos necessários pra levar o título.';
    end if;

    for r in select * from notif_recipients(h.pelada_id, '00000000-0000-0000-0000-000000000000'::uuid) loop
      insert into notifications (user_id, pelada_id, type, title, body)
      values (r.user_id, h.pelada_id, 'mercado_results_votacao', v_title, v_body);
      perform notif_fire_push(r.user_id, v_title, v_body);
    end loop;

    -- 2) O aviso das ESTATÍSTICAS só sai quando houve número: sem nada marcado
    --    em campo, não há o que anunciar, e aviso vazio ensina a ignorar aviso.
    if v_champion_name is not null then
      v_title := 'Melhor da rodada nas estatísticas';
      v_body := v_champion_name || ' liderou os números da rodada com ' || v_champion_pts
                || case when v_champion_pts = 1 then ' ponto.' else ' pontos.' end;

      for r in select * from notif_recipients(h.pelada_id, '00000000-0000-0000-0000-000000000000'::uuid) loop
        insert into notifications (user_id, pelada_id, type, title, body)
        values (r.user_id, h.pelada_id, 'mercado_results_estatisticas', v_title, v_body);
        perform notif_fire_push(r.user_id, v_title, v_body);
      end loop;
    end if;

    update pelada_history set results_notified_at = now() where id = h.id;
  end loop;
end;
$$;

revoke all on function check_mercado_results() from public;
revoke execute on function check_mercado_results() from anon;
grant execute on function check_mercado_results() to authenticated;

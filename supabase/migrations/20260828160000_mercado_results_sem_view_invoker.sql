-- O anúncio do Tribunal nunca saía pelo cron.
--
-- `check_mercado_results` é `security definer`, mas lia `pelada_vote_averages`,
-- que desde 20260812220000 é `security_invoker` e cai em
-- `get_pelada_vote_averages()` — cuja primeira linha é
-- `if auth.uid() is null then raise exception 'sessão expirada'`.
-- No pg_cron não existe sessão: a checagem estourava a cada 10 minutos,
-- `results_notified_at` nunca era gravado e ninguém recebia o resultado.
-- As duas últimas notificações `mercado_results` em produção são de 15/08 e
-- 22/08, ainda com o texto anterior à mudança de 27/08.
--
-- E pela chamada do cliente o defeito era pior por ser silencioso: a view
-- filtra por `is_pelada_member()` do CHAMADOR, então quem abrisse o app
-- anunciava com o que ELE pode ver — para uma pelada de que não participa o
-- MVP saía nulo, a mensagem virava "sem votos suficientes" e
-- `results_notified_at` era carimbado com a versão errada, de vez.
--
-- Correção: a média é calculada aqui dentro, sobre `pelada_votes`, que esta
-- função já pode ler por ser definer. A regra não muda — mínimo de 3 votos,
-- maior média arredondada a 2 casas (igual à view e ao `computeTitles` do
-- app), empate desempatado por nome.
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

    -- MVP: o que a votação decidiu. Mesma regra do app — mínimo de 3 votos,
    -- maior média, empate desempatado por nome. Lido da tabela base, e não da
    -- view guardada, porque quem chama isto é o cron, sem sessão.
    select phg.name into v_mvp_name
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

    v_title := 'Resultado do Tribunal da Pelada';
    if v_votos = 0 then
      v_body := 'A votação encerrou sem nenhuma nota. Os números da rodada estão nos Vencedores do Dia.';
    elsif v_mvp_name is not null and v_champion_name is not null and v_mvp_name <> v_champion_name then
      v_body := v_mvp_name || ' foi o melhor da rodada nas notas, e ' || v_champion_name
                || ' liderou em pontos. Confira os Vencedores do Dia.';
    elsif v_mvp_name is not null then
      v_body := v_mvp_name || ' foi o melhor da rodada nas notas! Confira os Vencedores do Dia.';
    elsif v_champion_name is not null then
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

revoke all on function check_mercado_results() from public;
revoke execute on function check_mercado_results() from anon;
grant execute on function check_mercado_results() to authenticated;

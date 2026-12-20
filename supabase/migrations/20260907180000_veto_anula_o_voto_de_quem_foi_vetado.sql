-- O veto passa a ter DUAS funções (pedido do dono, 07/09/2026).
--
-- Antes ele só carimbava um "debuff" em quem levou o veto — pesava na conta do
-- Pereba e nada mais. Agora ele também **anula o voto que a pessoa vetada deu
-- em quem a vetou**: se eu veto o Fulano, a nota que o Fulano me deu não conta
-- mais na minha média.
--
-- Por que isso faz sentido: vetar é dizer "não quero ser avaliado por essa
-- pessoa". Deixar a nota dela valendo mantinha de pé exatamente aquilo que o
-- veto existe para desarmar — e a retaliação (dar 1 estrela em quem te vetou)
-- saía de graça.
--
-- A anulação é de LEITURA, não de escrita: o voto continua na tabela. Apagar
-- linha de voto por causa de veto é irreversível (desfez o veto, o voto teria
-- que voltar), e o registro do que cada um votou é o que sustenta contestação.
-- Some o EFEITO, não o registro.
--
-- Regra, escrita uma vez e repetida nas três funções que leem voto:
--   um voto de V para R é anulado quando existe veto de R para V na MESMA
--   rodada (R vetou V, então o voto de V em R não vale).

create or replace function get_pelada_vote_averages()
returns table(history_id uuid, ratee_member_id uuid, avg_stars numeric, vote_count bigint)
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if auth.uid() is null then raise exception 'sessão expirada'; end if;

  return query
    select v.history_id, v.ratee_member_id,
           avg(v.stars)::numeric(10, 2), count(*)
      from pelada_votes v
      join pelada_history h on h.id = v.history_id
     where (is_pelada_organizer(h.pelada_id) or is_pelada_member(h.pelada_id))
       and (h.voting_closes_at is null or h.voting_closes_at <= now())
       and not exists (
         select 1 from pelada_vetos x
          where x.history_id = v.history_id
            and x.voter_member_id = v.ratee_member_id
            and x.ratee_member_id = v.voter_member_id
       )
     group by v.history_id, v.ratee_member_id;
end;
$$;

-- Quem levou nota vê quem votou nele (Jogador Pro). O voto anulado continua
-- aparecendo, carimbado: sumir sem explicação faria a pessoa achar que o outro
-- não votou — e ela é justamente quem sabe que vetou alguém.
drop function if exists get_received_votes(uuid);
create function get_received_votes(p_history_id uuid)
returns table(voter_member_id uuid, voter_name text, stars integer, anulado boolean)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_pelada_id uuid;
  v_my_member_id uuid;
begin
  select pelada_id into v_pelada_id from pelada_history where id = p_history_id;
  if v_pelada_id is null then
    raise exception 'rodada não encontrada';
  end if;

  select m.id into v_my_member_id
    from members m where m.pelada_id = v_pelada_id and m.user_id = auth.uid();
  if v_my_member_id is null then
    raise exception 'você não é membro desta pelada';
  end if;

  return query
    select v.voter_member_id, m.name, v.stars,
           exists (
             select 1 from pelada_vetos x
              where x.history_id = v.history_id
                and x.voter_member_id = v.ratee_member_id
                and x.ratee_member_id = v.voter_member_id
           ) as anulado
      from pelada_votes v
      join members m on m.id = v.voter_member_id
     where v.history_id = p_history_id and v.ratee_member_id = v_my_member_id
     order by v.stars desc, m.name asc;
end;
$$;

revoke all on function get_received_votes(uuid) from public;
revoke execute on function get_received_votes(uuid) from anon;
grant execute on function get_received_votes(uuid) to authenticated;

-- O anúncio do resultado calcula a média por conta própria (roda no cron, sem
-- sessão, então não pode ler a função acima). Mesma regra, repetida aqui.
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
    select count(*) into v_votos
      from pelada_votes v
     where v.history_id = h.id
       and not exists (
         select 1 from pelada_vetos x
          where x.history_id = v.history_id
            and x.voter_member_id = v.ratee_member_id
            and x.ratee_member_id = v.voter_member_id
       );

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

    -- Lado VOTAÇÃO: mínimo de 3 votos VÁLIDOS, maior média, empate por nome.
    select phg.name, round(va.avg_stars * 2, 2), va.vote_count
      into v_mvp_name, v_mvp_nota, v_mvp_votos
      from (
        select v.ratee_member_id,
               avg(v.stars)::numeric(10, 2) as avg_stars,
               count(*) as vote_count
          from pelada_votes v
         where v.history_id = h.id
           and not exists (
             select 1 from pelada_vetos x
              where x.history_id = v.history_id
                and x.voter_member_id = v.ratee_member_id
                and x.ratee_member_id = v.voter_member_id
           )
         group by v.ratee_member_id
      ) va
      join pelada_history_participants phg
        on phg.history_id = h.id and phg.member_id = va.ratee_member_id
     where va.vote_count >= 3
     order by va.avg_stars desc, phg.name asc
     limit 1;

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

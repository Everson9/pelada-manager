-- Dois defeitos do Tribunal achados na investigação de 2026-08-23, quando o
-- dono relatou que "o tribunal de notas fechou sozinho do nada sem votos de
-- ninguém". Ver `.specs/features/tribunal-eleitorado-e-resultado/spec.md`.

-- ---------------------------------------------------------------------------
-- TER-02 — quem finaliza a rodada nunca era chamado a votar.
--
-- `notif_recipients(pelada_id, ator)` exclui o ator, e isso é a regra certa
-- pra quase tudo: quem marcou o gol não precisa ser avisado de que marcou.
--
-- Só que este aviso não é sobre o que o ator fez — é um CONVITE pra uma coisa
-- nova que abriu. E quem encerra a rodada é o organizador, que quase sempre
-- jogou. Ele era justamente o único que nunca era chamado.
--
-- Na rodada de 22/08 isso se somou ao fato de o dono não estar escalado: da
-- última partida até o push do resultado, o Tribunal não mandou um único sinal
-- pra ele. Daí a impressão de que "fechou sozinho".
--
-- O uuid zerado é o mesmo truque que `check_mercado_results` já usava pra dizer
-- "não exclua ninguém".
create or replace function trg_notify_on_round_finished()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_title text;
  v_body text;
  r record;
begin
  begin
    v_title := 'Pelada finalizada';
    v_body := 'A rodada acabou — dá as notas no Tribunal da Pelada.';

    for r in select * from notif_recipients(new.pelada_id, '00000000-0000-0000-0000-000000000000'::uuid) loop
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

-- ---------------------------------------------------------------------------
-- TER-01 — o resultado anunciava campeão de uma votação que não houve.
--
-- `check_mercado_results` escolhe o "melhor da rodada" por PONTOS DE PARTIDA
-- (vitórias×3 + empates + gols×2 + assistências + desarmes + defesas difíceis),
-- não por voto. Com a votação zerada ele anunciava campeão do mesmo jeito.
--
-- Em 22/08 saiu "Felipe foi o melhor da rodada! Confira os Vencedores do Dia no
-- Tribunal da Pelada" com `pelada_votes` vazia. O cálculo até é coerente com o
-- destino — "Vencedores do Dia" É a tela de pontos por partida —, mas o título
-- diz "Resultado do Tribunal" e o push chega no horário do fechamento da
-- votação. Lê-se como veredito de voto.
--
-- Agora, quando ninguém votou, a notificação não corona ninguém: ela conta o
-- que de fato aconteceu e aponta pros números, que é o que existe. Havendo
-- voto, o texto é o de sempre.
create or replace function check_mercado_results()
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  h record;
  v_champion_name text;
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

    v_title := 'Resultado do Tribunal da Pelada';
    if v_votos = 0 then
      -- Ninguém votou: não existe "melhor da rodada" pra anunciar. O que existe
      -- são os números da partida, e é pra eles que o texto aponta.
      v_body := 'A votação encerrou sem nenhuma nota. Os números da rodada estão nos Vencedores do Dia.';
    elsif v_champion_name is not null then
      v_body := v_champion_name || ' foi o melhor da rodada! Confira os Vencedores do Dia no Tribunal da Pelada.';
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

-- Corrige os votos semeados em `20260822010000`: todo mundo saiu com a mesma
-- média (8,06 na escala da tela).
--
-- O erro estava na variação da nota: `length(member_id::text)`. Todo UUID tem
-- 36 caracteres, então o termo era constante e cada votante dava a MESMA nota
-- pra todos os alvos. As médias empataram e o ranking da rodada ficou sem
-- ordem nenhuma — o que não exercita nada.
--
-- Agora a nota varia por (votante, alvo) via `hashtext`, com um viés por
-- jogador pra existirem craques e perebas de verdade. Continua determinístico:
-- rodar de novo dá o mesmo resultado.
--
-- Só mexe em pelada de teste, e só nos votos SEMEADOS — o voto real do dono
-- (que ele deu pela tela no UAT) não é tocado.

do $$
declare
  r_hist record;
  r_votante record;
  r_alvo record;
  v_pior uuid;
  v_base int;
  v_estrelas int;
  v_atualizados int := 0;
begin
  for r_hist in
    select h.id as history_id, h.pelada_id, p.name, p.owner_id
      from pelada_history h
      join peladas p on p.id = h.pelada_id
     where p.invite_code like 'TESTE%'
       and h.id = (select h2.id from pelada_history h2 where h2.pelada_id = h.pelada_id order by h2.created_at desc limit 1)
  loop
    select hp.member_id into v_pior
      from pelada_history_participants hp
      join members m on m.id = hp.member_id
     where hp.history_id = r_hist.history_id
       and m.user_id is not null
       and m.user_id <> r_hist.owner_id
     order by hp.name
     limit 1;

    for r_votante in
      select hp.member_id
        from pelada_history_participants hp
        join members m on m.id = hp.member_id
       where hp.history_id = r_hist.history_id
         and m.user_id is not null
         and m.user_id <> r_hist.owner_id
    loop
      for r_alvo in
        select hp.member_id
          from pelada_history_participants hp
          join members m on m.id = hp.member_id
         where hp.history_id = r_hist.history_id
           and m.user_id is not null
           and hp.member_id <> r_votante.member_id
      loop
        -- Viés por jogador (0..2): dá craque e perna-de-pau, em vez de todo
        -- mundo na média. Some com a variação de quem está votando.
        v_base := abs(hashtext(r_alvo.member_id::text)) % 3;
        v_estrelas := 2 + v_base + (abs(hashtext(r_votante.member_id::text || r_alvo.member_id::text)) % 2);
        if r_alvo.member_id = v_pior then
          v_estrelas := 1 + (abs(hashtext(r_votante.member_id::text)) % 2);
        end if;
        v_estrelas := greatest(1, least(5, v_estrelas));

        update pelada_votes
           set stars = v_estrelas
         where history_id = r_hist.history_id
           and voter_member_id = r_votante.member_id
           and ratee_member_id = r_alvo.member_id;
        v_atualizados := v_atualizados + 1;
      end loop;
    end loop;
  end loop;

  raise notice 'notas re-semeadas: %', v_atualizados;
end $$;

do $$
declare
  r record;
begin
  for r in
    select hp.name as jogador, round(avg(v.stars)::numeric, 2) as media, count(*) as votos
      from pelada_votes v
      join pelada_history h on h.id = v.history_id
      join peladas p on p.id = h.pelada_id
      join pelada_history_participants hp on hp.history_id = v.history_id and hp.member_id = v.ratee_member_id
     where p.invite_code like 'TESTE%'
     group by hp.name
     order by media desc
  loop
    raise notice '% -> media % (% votos)', r.jogador, r.media, r.votos;
  end loop;
end $$;

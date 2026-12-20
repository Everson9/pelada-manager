-- Semeia votos e vetos do Tribunal nas peladas de TESTE, pro UAT.
--
-- Por que existe: `submit_vote` resolve o votante por `auth.uid()`, e as 29
-- contas fictícias não conseguem logar (o Turnstile está ativo no servidor).
-- Sem votos de terceiros, nada do resultado do Tribunal dá pra provar — média
-- das notas, "Pereba", "Notas recebidas" e os títulos que exigem
-- MIN_VOTES_FOR_TITLE = 3 ficam todos vazios.
--
-- O caminho de ENVIO já foi provado no UAT com o voto real do dono; o que
-- falta exercitar é a AGREGAÇÃO, e pra isso o que importa é existirem linhas.
--
-- Travas, na mesma linha do `seed_test_participation`:
--   * só mexe em pelada cujo `invite_code` começa em 'TESTE';
--   * só na rodada arquivada mais recente de cada uma;
--   * nunca vota em nome do DONO (a nota dele é dado real do teste manual);
--   * `on conflict do nothing` — rodar de novo não duplica nem sobrescreve.
--
-- Como desfazer (depois do UAT, junto com o resto da massa de teste):
--   delete from pelada_votes where history_id in (
--     select h.id from pelada_history h join peladas p on p.id = h.pelada_id
--     where p.invite_code like 'TESTE%');
--   (idem para pelada_vetos e pelada_vote_completions)

do $$
declare
  r_hist record;
  r_votante record;
  r_alvo record;
  v_estrelas int;
  v_pior uuid;
  v_indice int;
  v_semeados int := 0;
  v_vetos int := 0;
begin
  for r_hist in
    select h.id as history_id, h.pelada_id, p.name
      from pelada_history h
      join peladas p on p.id = h.pelada_id
     where p.invite_code like 'TESTE%'
       and h.id = (
         select h2.id from pelada_history h2
          where h2.pelada_id = h.pelada_id
          order by h2.created_at desc
          limit 1
       )
  loop
    -- O "pior da rodada": o alvo dos vetos e das notas baixas. Escolhido de
    -- forma estável (o primeiro por nome) pra o resultado ser repetível.
    select hp.member_id into v_pior
      from pelada_history_participants hp
      join members m on m.id = hp.member_id
     where hp.history_id = r_hist.history_id
       and m.user_id is not null
       and not exists (select 1 from peladas p where p.id = r_hist.pelada_id and p.owner_id = m.user_id)
     order by hp.name
     limit 1;

    v_indice := 0;
    for r_votante in
      select hp.member_id, m.user_id
        from pelada_history_participants hp
        join members m on m.id = hp.member_id
       where hp.history_id = r_hist.history_id
         and m.user_id is not null
         -- O dono vota pela tela, no teste manual. Não forjar a nota dele.
         and not exists (select 1 from peladas p where p.id = r_hist.pelada_id and p.owner_id = m.user_id)
       order by hp.name
    loop
      v_indice := v_indice + 1;

      for r_alvo in
        select hp.member_id
          from pelada_history_participants hp
          join members m on m.id = hp.member_id
         where hp.history_id = r_hist.history_id
           and m.user_id is not null
           and hp.member_id <> r_votante.member_id
         order by hp.name
      loop
        -- Notas variadas, mas determinísticas: o "pior" leva 1-2, o resto 3-5.
        if r_alvo.member_id = v_pior then
          v_estrelas := 1 + (v_indice % 2);
        else
          v_estrelas := 3 + ((v_indice + length(r_alvo.member_id::text)) % 3);
        end if;

        insert into pelada_votes (history_id, voter_member_id, ratee_member_id, stars)
        values (r_hist.history_id, r_votante.member_id, r_alvo.member_id, v_estrelas)
        on conflict (history_id, voter_member_id, ratee_member_id) do nothing;
        v_semeados := v_semeados + 1;
      end loop;

      -- Dois terços dos votantes vetam o pior; o resto não veta ninguém —
      -- veto é opcional, e o resultado tem que aguentar isso.
      if v_pior is not null and v_indice % 3 <> 0 then
        insert into pelada_vetos (history_id, voter_member_id, ratee_member_id)
        values (r_hist.history_id, r_votante.member_id, v_pior)
        on conflict (history_id, voter_member_id) do nothing;
        v_vetos := v_vetos + 1;
      end if;

      insert into pelada_vote_completions (history_id, voter_member_id)
      values (r_hist.history_id, r_votante.member_id)
      on conflict (history_id, voter_member_id) do nothing;
    end loop;

    raise notice 'pelada "%": % votantes semeados', r_hist.name, v_indice;
  end loop;

  raise notice 'votos gravados: % · vetos: %', v_semeados, v_vetos;
end $$;

-- Conferência: média por jogador e contagem de votos na rodada semeada.
do $$
declare
  r record;
begin
  for r in
    select p.name as pelada, hp.name as jogador,
           round(avg(v.stars)::numeric, 2) as media,
           count(*) as votos,
           (select count(*) from pelada_vetos x where x.history_id = v.history_id and x.ratee_member_id = v.ratee_member_id) as vetos
      from pelada_votes v
      join pelada_history h on h.id = v.history_id
      join peladas p on p.id = h.pelada_id
      join pelada_history_participants hp on hp.history_id = v.history_id and hp.member_id = v.ratee_member_id
     where p.invite_code like 'TESTE%'
     group by p.name, hp.name, v.history_id, v.ratee_member_id
     order by media asc
     limit 5
  loop
    raise notice 'pior avaliado — %/%: media % (% votos, % vetos)', r.pelada, r.jogador, r.media, r.votos, r.vetos;
  end loop;
end $$;

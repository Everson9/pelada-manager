-- Quem fez check-in e não entrou em quadra vota, mas não recebe nota.
--
-- O histórico da rodada guarda todo mundo com `presente = true`, não só quem
-- jogou. Isso é proposital para o VOTO: quem chegou, esperou a noite toda e
-- nunca foi chamado assistiu aos jogos e tem opinião. Mas ele também aparecia
-- na lista de quem LEVA nota, e aí a pelada dava estrelas a alguém por uma
-- partida que ninguém viu ele jogar. Decisão do dono em 2026-08-27.
--
-- A ressalva que evita reescrever o passado: rodada arquivada antes de
-- `games_played` ser gravado tem zero para todo mundo. Recusar ali travaria a
-- votação inteira de rodadas antigas. Por isso a guarda só morde quando a
-- rodada TEM registro de partidas — ou seja, quando pelo menos uma pessoa
-- jogou alguma. É a mesma regra de `src/lib/tribunalNotas.ts`, que decide o
-- que a tela oferece; esta aqui decide o que o banco aceita.
--
-- Só o lado avaliado muda. A guarda do votante ("você não jogou nesta pelada")
-- continua sendo estar no histórico, exatamente como era.

create or replace function public.rodada_tem_registro_de_partidas(p_history_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from pelada_history_participants
    where history_id = p_history_id and coalesce(games_played, 0) > 0
  );
$$;

create or replace function public.pode_receber_nota(p_history_id uuid, p_member_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from pelada_history_participants
    where history_id = p_history_id
      and member_id = p_member_id
      and (
        coalesce(games_played, 0) > 0
        or not rodada_tem_registro_de_partidas(p_history_id)
      )
  );
$$;

create or replace function public.submit_vote(p_history_id uuid, p_ratee_member_id uuid, p_stars integer)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_pelada_id uuid;
  v_voter_member_id uuid;
  v_voting_closes_at timestamptz;
begin
  if p_ratee_member_id is null then
    raise exception 'jogador avaliado inválido';
  end if;

  select pelada_id, voting_closes_at into v_pelada_id, v_voting_closes_at
    from pelada_history where id = p_history_id;
  if v_pelada_id is null then
    raise exception 'histórico não encontrado';
  end if;
  if now() > v_voting_closes_at then
    raise exception 'janela de votação encerrada';
  end if;

  if p_stars < 1 or p_stars > 5 then
    raise exception 'nota inválida';
  end if;

  select m.id into v_voter_member_id
    from members m where m.pelada_id = v_pelada_id and m.user_id = auth.uid();
  if v_voter_member_id is null then
    raise exception 'você não é membro desta pelada';
  end if;
  if v_voter_member_id = p_ratee_member_id then
    raise exception 'não é possível se auto-avaliar';
  end if;

  if not exists (
    select 1 from pelada_history_participants
    where history_id = p_history_id and member_id = v_voter_member_id
  ) then
    raise exception 'você não jogou nesta pelada';
  end if;
  if not pode_receber_nota(p_history_id, p_ratee_member_id) then
    raise exception 'este jogador não entrou em quadra nesta rodada';
  end if;

  insert into pelada_votes (history_id, voter_member_id, ratee_member_id, stars)
  values (p_history_id, v_voter_member_id, p_ratee_member_id, p_stars)
  on conflict (history_id, voter_member_id, ratee_member_id)
  do update set stars = excluded.stars;
end;
$$;

create or replace function public.submit_veto(p_history_id uuid, p_ratee_member_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_pelada_id uuid;
  v_voter_member_id uuid;
  v_voting_closes_at timestamptz;
begin
  if p_ratee_member_id is null then raise exception 'jogador vetado inválido'; end if;

  select pelada_id, voting_closes_at into v_pelada_id, v_voting_closes_at
    from pelada_history where id = p_history_id;
  if v_pelada_id is null then raise exception 'histórico não encontrado'; end if;
  if now() > v_voting_closes_at then raise exception 'janela de votação encerrada'; end if;

  select m.id into v_voter_member_id
    from members m where m.pelada_id = v_pelada_id and m.user_id = auth.uid();
  if v_voter_member_id is null then raise exception 'você não é membro desta pelada'; end if;
  if v_voter_member_id = p_ratee_member_id then raise exception 'não é possível se auto-vetar'; end if;

  if not exists (
    select 1 from pelada_history_participants
    where history_id = p_history_id and member_id = v_voter_member_id
  ) then raise exception 'você não jogou nesta pelada'; end if;
  if not pode_receber_nota(p_history_id, p_ratee_member_id) then
    raise exception 'este jogador não entrou em quadra nesta rodada';
  end if;

  insert into pelada_vetos (history_id, voter_member_id, ratee_member_id)
  values (p_history_id, v_voter_member_id, p_ratee_member_id)
  on conflict (history_id, voter_member_id) do update set ratee_member_id = excluded.ratee_member_id;
end;
$$;

-- Nenhuma das duas é chamada pelo cliente: elas existem para o `submit_vote` e
-- o `submit_veto`, que rodam como dono e alcançam as duas de qualquer jeito.
revoke all on function public.rodada_tem_registro_de_partidas(uuid) from anon, authenticated;
revoke all on function public.pode_receber_nota(uuid, uuid) from anon, authenticated;

-- Bug: submit_vote never checked the voter (or the ratee) actually played
-- that round — anyone who's a member of the pelada could rate players in a
-- round they never showed up to, and could even vote for themselves.
-- submit_veto already had both checks (participation both ways + no
-- self-veto); submit_vote gets the same treatment here.
create or replace function submit_vote(
  p_history_id uuid,
  p_ratee_member_id uuid,
  p_stars integer
)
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
  if not exists (
    select 1 from pelada_history_participants
    where history_id = p_history_id and member_id = p_ratee_member_id
  ) then
    raise exception 'jogador avaliado não jogou nesta pelada';
  end if;

  insert into pelada_votes (history_id, voter_member_id, ratee_member_id, stars)
  values (p_history_id, v_voter_member_id, p_ratee_member_id, p_stars)
  on conflict (history_id, voter_member_id, ratee_member_id)
  do update set stars = excluded.stars;
end;
$$;

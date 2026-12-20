-- Revert Mercado das Notas stars scale to fixed 1-5 — the 5/10 configurable
-- scale (20260807120000) was never used in practice (usuário decidiu manter
-- só 5 estrelas); removing the option instead of leaving dead config around.

update peladas set mercado_stars_scale = 5 where mercado_stars_scale <> 5;

alter table peladas drop constraint if exists peladas_mercado_stars_scale_check;
alter table peladas add constraint peladas_mercado_stars_scale_check check (mercado_stars_scale = 5);

alter table pelada_votes drop constraint if exists pelada_votes_stars_check;
alter table pelada_votes add constraint pelada_votes_stars_check check (stars between 1 and 5);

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

  insert into pelada_votes (history_id, voter_member_id, ratee_member_id, stars)
  values (p_history_id, v_voter_member_id, p_ratee_member_id, p_stars)
  on conflict (history_id, voter_member_id, ratee_member_id)
  do update set stars = excluded.stars;
end;
$$;

revoke all on function submit_vote(uuid, uuid, integer) from public;
grant execute on function submit_vote(uuid, uuid, integer) to authenticated;

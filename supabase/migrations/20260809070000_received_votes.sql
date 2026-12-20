-- "Notas recebidas" (Jogador Pro) — a member sees who voted them how many
-- stars, for a given round. Breaks the vote's anonymity ON PURPOSE, but only
-- towards the ratee themselves — nobody else (not even dono/diretoria) can
-- call this for someone else's votes. Pro-gating is client-side only, same
-- established pattern as submit_veto (no server-side subscription check).
-- Works identically live (voting still open) or after the round's history —
-- pelada_votes rows aren't deleted when voting closes.
create or replace function get_received_votes(p_history_id uuid)
returns table(voter_member_id uuid, voter_name text, stars integer)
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
    select v.voter_member_id, m.name, v.stars
      from pelada_votes v
      join members m on m.id = v.voter_member_id
     where v.history_id = p_history_id and v.ratee_member_id = v_my_member_id
     order by v.stars desc, m.name asc;
end;
$$;

revoke all on function get_received_votes(uuid) from public;
revoke execute on function get_received_votes(uuid) from anon;
grant execute on function get_received_votes(uuid) to authenticated;

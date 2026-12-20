-- Mercado das Notas configuration: diretoria can pick a 5 or 10-star scale for
-- "Dar notas" (previously hardcoded to 1-5), and how many hours the voting
-- window stays open at finalização (previously always the RPC default of 5h,
-- unreachable from the client). Also announces the result once the window
-- closes — before this, nothing happened server-side at all when
-- voting_closes_at passed; players only saw the result if they happened to
-- open "Vencedores do Dia" on their own.

alter table peladas add column if not exists mercado_stars_scale integer not null default 5
  check (mercado_stars_scale in (5, 10));
alter table peladas add column if not exists mercado_voting_window_hours integer not null default 5
  check (mercado_voting_window_hours between 1 and 10);

alter table pelada_history add column if not exists results_notified_at timestamptz;

-- Widen the scale check; the actual per-pelada limit (5 or 10) is enforced in
-- submit_vote below, since a table CHECK can't reference another table's row.
alter table pelada_votes drop constraint if exists pelada_votes_stars_check;
alter table pelada_votes add constraint pelada_votes_stars_check check (stars between 1 and 10);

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
  v_stars_scale integer;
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

  select mercado_stars_scale into v_stars_scale from peladas where id = v_pelada_id;
  if p_stars < 1 or p_stars > coalesce(v_stars_scale, 5) then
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

-- Announces the result once, the first time anyone pulls after the window
-- has passed — same opportunistic no-pg_cron pattern as the other checks.
create or replace function check_mercado_results()
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  h record;
  v_title text;
  v_body text;
  r record;
begin
  for h in
    select id, pelada_id from pelada_history
     where results_notified_at is null and now() >= voting_closes_at
  loop
    v_title := 'Resultado do Mercado das Notas';
    v_body := 'A votação encerrou — confira quem foi o melhor (e o Bagre/Pereba) da rodada.';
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

-- Fase 4: "Mercado das notas" hub. Adds:
--   1. Anonymous vetos (one "pior da rodada" ballot per voter per round) —
--      same anonymity boundary/pattern as pelada_votes/submit_vote.
--   2. A voter-count-only progress view (no ratings/vetos leak, just "N já
--      votaram") so the "Votação" tab can show progress without breaking
--      anonymity.
--   3. A round_finished notification fired to EVERY participant (not just
--      whoever tapped "Finalizar") when archive_pelada_history runs.
--   4. pelada_history.event_id exposed to the client (was already a column,
--      just never selected/typed) so the "Partidas" tab can read that
--      event's match_history (winner/timestamp) — team rosters per match
--      were never captured anywhere, so that level of detail isn't
--      reconstructable; this is the honest subset that is.

-- 1. Vetos -------------------------------------------------------------------

create table if not exists pelada_vetos (
  id uuid primary key default gen_random_uuid(),
  history_id uuid not null references pelada_history(id) on delete cascade,
  voter_member_id uuid not null references members(id) on delete cascade,
  ratee_member_id uuid not null references members(id) on delete cascade,
  created_at timestamptz not null default now(),
  unique (history_id, voter_member_id)
);

alter table pelada_vetos enable row level security;
-- Same anonymity boundary as pelada_votes: zero select policy, on purpose.
-- Only submit_veto (security definer) writes here; only the aggregate view
-- below reads it back, and it never carries a voter identity.

create or replace view pelada_veto_counts as
  select v.history_id, v.ratee_member_id, count(*) as veto_count
  from pelada_vetos v
  where exists (
    select 1 from pelada_history h
    where h.id = v.history_id
      and (is_pelada_organizer(h.pelada_id) or is_pelada_member(h.pelada_id))
  )
  group by v.history_id, v.ratee_member_id;

grant select on pelada_veto_counts to authenticated;

create or replace function submit_veto(
  p_history_id uuid,
  p_ratee_member_id uuid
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
  if not exists (
    select 1 from pelada_history_participants
    where history_id = p_history_id and member_id = p_ratee_member_id
  ) then raise exception 'jogador vetado não jogou nesta pelada'; end if;

  insert into pelada_vetos (history_id, voter_member_id, ratee_member_id)
  values (p_history_id, v_voter_member_id, p_ratee_member_id)
  on conflict (history_id, voter_member_id) do update set ratee_member_id = excluded.ratee_member_id;
end;
$$;

revoke all on function submit_veto(uuid, uuid) from public;
revoke execute on function submit_veto(uuid, uuid) from anon;
grant execute on function submit_veto(uuid, uuid) to authenticated;

-- 2. Voting progress (count-only, no identity/rating leak) -------------------

create or replace view pelada_vote_progress as
  select v.history_id, count(distinct v.voter_member_id) as voter_count
  from pelada_votes v
  where exists (
    select 1 from pelada_history h
    where h.id = v.history_id
      and (is_pelada_organizer(h.pelada_id) or is_pelada_member(h.pelada_id))
  )
  group by v.history_id;

grant select on pelada_vote_progress to authenticated;

-- 3. round_finished notification, everyone (not just the finalizer) ---------

alter table notifications drop constraint if exists notifications_type_check;
alter table notifications add constraint notifications_type_check check (
  type in (
    'confirmation', 'round_opened', 'round_cancelled', 'payment_reminder',
    'monthly_payment_open', 'monthly_due_reminder', 'monthly_payment_overdue',
    'round_finished'
  )
);

create or replace function trg_notify_on_round_finished()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor_user_id uuid;
  v_title text;
  v_body text;
  r record;
begin
  begin
    v_actor_user_id := auth.uid();
    v_title := 'Pelada finalizada';
    v_body := 'A rodada acabou — dá as notas no Mercado das Notas.';

    for r in select * from notif_recipients(new.pelada_id, coalesce(v_actor_user_id, '00000000-0000-0000-0000-000000000000'::uuid)) loop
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

drop trigger if exists notify_on_round_finished on pelada_history;
create trigger notify_on_round_finished
  after insert on pelada_history
  for each row execute function trg_notify_on_round_finished();

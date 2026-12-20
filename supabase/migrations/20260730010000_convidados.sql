-- Fase 2: convidados. A member may bring guests to a single round — the guest
-- goes through the exact same diarista confirmation flow (fila, pagamento via
-- diarista_pagamentos/pagou_em), just with no login and no lasting profile:
-- once the round is archived, the guest member row is purged (history already
-- has its own frozen snapshot in pelada_history_participants, same as anyone
-- else who checked in).

alter table peladas add column if not exists convite_limit_por_membro int not null default 0;

alter table members add column if not exists is_guest boolean not null default false;
alter table members add column if not exists convidado_por_member_id uuid references members(id) on delete set null;

-- Regular members can't write to `members` directly (RLS: "org write members"
-- is organizer-only), so bringing a guest needs a security-definer RPC, same
-- pattern as set_my_status.
create or replace function add_guest(p_event_id uuid, p_name text)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_pelada_id uuid;
  v_caller_member uuid;
  v_blocked boolean;
  v_limit int;
  v_brought int;
  v_name text;
  v_new_member uuid;
begin
  v_name := trim(p_name);
  if v_name = '' then raise exception 'nome do convidado é obrigatório'; end if;

  select e.pelada_id into v_pelada_id from events e where e.id = p_event_id;
  if v_pelada_id is null then raise exception 'rodada não encontrada'; end if;

  select m.id, m.bloqueado into v_caller_member, v_blocked
    from members m where m.pelada_id = v_pelada_id and m.user_id = auth.uid();
  if v_caller_member is null then raise exception 'não é membro desta pelada'; end if;
  if v_blocked then raise exception 'sua participação nesta pelada está bloqueada'; end if;

  select convite_limit_por_membro into v_limit from peladas where id = v_pelada_id;
  if coalesce(v_limit, 0) <= 0 then
    raise exception 'convites não estão habilitados nesta pelada';
  end if;

  select count(*) into v_brought
    from event_participants ep
    join members m on m.id = ep.member_id
   where ep.event_id = p_event_id and m.convidado_por_member_id = v_caller_member;
  if v_brought >= v_limit then
    raise exception 'limite de % convidado(s) já atingido nesta rodada', v_limit;
  end if;

  insert into members (id, pelada_id, name, tier, is_guest, convidado_por_member_id)
  values (gen_random_uuid(), v_pelada_id, v_name, 'diarista', true, v_caller_member)
  returning id into v_new_member;

  insert into event_participants (event_id, member_id, status, confirmou_em)
  values (p_event_id, v_new_member, 'confirmou', now());

  return v_new_member;
end;
$$;

revoke all on function add_guest(uuid, text) from public;
revoke execute on function add_guest(uuid, text) from anon;
grant execute on function add_guest(uuid, text) to authenticated;

-- Purge guest rows once the round they played is archived — history already
-- has what it needs from the insert above (this runs after that insert).
create or replace function archive_pelada_history(
  p_event_id uuid,
  p_voting_window_hours integer default 5
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_pelada_id uuid;
  v_started_at timestamptz;
  v_matches_played integer;
  v_history_id uuid;
  v_eligible_voters integer;
begin
  select pelada_id, match_day_started_at, matches_played
    into v_pelada_id, v_started_at, v_matches_played
    from events where id = p_event_id;

  if v_pelada_id is null then raise exception 'evento não encontrado'; end if;
  if not is_pelada_organizer(v_pelada_id) then
    raise exception 'apenas diretoria pode finalizar a pelada';
  end if;

  insert into pelada_history (pelada_id, event_id, started_at, finished_at, matches_count, voting_closes_at)
  values (v_pelada_id, p_event_id, v_started_at, now(), coalesce(v_matches_played, 0), now())
  returning id into v_history_id;

  insert into pelada_history_participants
    (history_id, member_id, name, gols_dia, assistencias_dia, faltas_dia, games_played)
  select v_history_id, m.id, m.name, ep.gols_dia, ep.assistencias_dia, ep.faltas_dia,
         coalesce(ep.games_played, 0)
    from event_participants ep
    join members m on m.id = ep.member_id
   where ep.event_id = p_event_id and ep.presente = true;

  select count(*) into v_eligible_voters
    from pelada_history_participants hp
    join members m on m.id = hp.member_id
   where hp.history_id = v_history_id and m.user_id is not null;

  if v_eligible_voters >= 2 then
    update pelada_history
       set voting_closes_at = now() + (p_voting_window_hours || ' hours')::interval
     where id = v_history_id;
  end if;

  delete from members m
   using event_participants ep
   where ep.event_id = p_event_id and ep.member_id = m.id and m.is_guest = true;

  return v_history_id;
end;
$$;

revoke all on function archive_pelada_history(uuid, integer) from public;
revoke execute on function archive_pelada_history(uuid, integer) from anon;
grant execute on function archive_pelada_history(uuid, integer) to authenticated;

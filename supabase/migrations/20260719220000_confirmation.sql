-- M2.6a — pelada lifecycle + capacity + timestamped confirmation, plus an
-- RPC-based self-report that closes a column-tampering hole from M2.1.

-- 1. Event lifecycle + capacity ----------------------------------------------
alter table events add column if not exists status text not null default 'rascunho'
  check (status in ('rascunho','aberta','em_jogo','finalizada'));
alter table events add column if not exists capacidade int;
alter table events add column if not exists aberta_em timestamptz;
alter table events add column if not exists corte_pagamento timestamptz;

-- 2. Confirmation / payment timestamps ---------------------------------------
alter table event_participants add column if not exists confirmou_em timestamptz;
alter table event_participants add column if not exists pagou_em timestamptz;

-- Backfill status for events created before M2.6a: a "started" round → em_jogo,
-- anything else already had a roster → treat as aberta.
update events set status = case when roster_closed then 'em_jogo' else 'aberta' end
  where status = 'rascunho';

-- 3. Security: RPC self-report replaces the M2.1 direct-update policy ---------
-- The old "member self-report" UPDATE policy could only validate the row's final
-- status + ownership, NOT which columns changed — a membro could tamper their own
-- pagou_em / team_id / presente. Remove it; self-report now goes through an RPC
-- that only ever touches status + confirmou_em and enforces the capacity cap.
drop policy if exists "member self-report" on event_participants;

create or replace function set_my_status(p_event_id uuid, p_status text)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_member uuid;
  v_cap int;
  v_taken int;
begin
  if p_status not in ('confirmou','desistiu') then
    raise exception 'status inválido';
  end if;

  select m.id into v_member
    from members m join events e on e.id = p_event_id
   where m.pelada_id = e.pelada_id and m.user_id = auth.uid();
  if v_member is null then
    raise exception 'não é membro desta pelada';
  end if;

  if p_status = 'confirmou' then
    select capacidade into v_cap from events where id = p_event_id;
    if v_cap is not null then
      select count(*) into v_taken from event_participants
        where event_id = p_event_id
          and status in ('confirmou','confirmado')
          and member_id <> v_member;
      if v_taken >= v_cap then
        raise exception 'Pelada lotada';
      end if;
    end if;
  end if;

  insert into event_participants (event_id, member_id, status, confirmou_em)
  values (p_event_id, v_member, p_status,
          case when p_status = 'confirmou' then now() else null end)
  on conflict (event_id, member_id) do update
    set status = excluded.status,
        confirmou_em = case
          when p_status = 'confirmou' and event_participants.confirmou_em is null then now()
          when p_status = 'desistiu' then null
          else event_participants.confirmou_em
        end;
end;
$$;
revoke all on function set_my_status(uuid, text) from public;
grant execute on function set_my_status(uuid, text) to authenticated;

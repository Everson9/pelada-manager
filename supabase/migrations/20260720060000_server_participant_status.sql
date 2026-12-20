-- Persist organizer status changes atomically. The former client-side snapshot
-- could be overwritten by a concurrent Realtime pull before its async upsert
-- reached Postgres.
create or replace function set_participant_status(
  p_event_id uuid,
  p_member_id uuid,
  p_status text
)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_pelada_id uuid;
begin
  if p_status not in ('confirmou', 'confirmado', 'desistiu') then
    raise exception 'status inválido';
  end if;

  select pelada_id into v_pelada_id from events where id = p_event_id;
  if v_pelada_id is null then raise exception 'pelada não encontrada'; end if;
  if not is_pelada_organizer(v_pelada_id) then raise exception 'sem permissão'; end if;
  if not exists (select 1 from members where id = p_member_id and pelada_id = v_pelada_id) then
    raise exception 'jogador não pertence a esta pelada';
  end if;

  insert into event_participants (event_id, member_id, status, confirmou_em, pagou_em)
  values (
    p_event_id,
    p_member_id,
    p_status,
    case when p_status = 'desistiu' then null else now() end,
    case when p_status = 'confirmado' then now() else null end
  )
  on conflict (event_id, member_id) do update set
    status = excluded.status,
    confirmou_em = case
      when p_status = 'desistiu' then null
      else coalesce(event_participants.confirmou_em, now())
    end,
    pagou_em = case
      when p_status = 'confirmado' then coalesce(event_participants.pagou_em, now())
      else null
    end;
end;
$$;

revoke all on function set_participant_status(uuid, uuid, text) from public;
grant execute on function set_participant_status(uuid, uuid, text) to authenticated;

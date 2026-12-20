-- Capacity is the number of final places, not a confirmation cap. Members may
-- keep confirming after it is reached; payment order resolves the places after
-- the configured cutoff.
create or replace function set_my_status(p_event_id uuid, p_status text)
returns void language plpgsql security definer set search_path = public as $$
declare v_member uuid;
begin
  if p_status not in ('confirmou','desistiu') then
    raise exception 'status invÃ¡lido';
  end if;

  select m.id into v_member
    from members m join events e on e.id = p_event_id
   where m.pelada_id = e.pelada_id and m.user_id = auth.uid();
  if v_member is null then raise exception 'nÃ£o Ã© membro desta pelada'; end if;

  insert into event_participants (event_id, member_id, status, confirmou_em)
  values (p_event_id, v_member, p_status,
          case when p_status = 'confirmou' then now() else null end)
  on conflict (event_id, member_id) do update
    set status = excluded.status,
        confirmou_em = case
          when p_status = 'confirmou' and event_participants.confirmou_em is null then now()
          when p_status = 'desistiu' then null
          else event_participants.confirmou_em end;
end; $$;

-- A player can record only their own arrival. The check is server-side so a
-- regular member never gets temporary local controls that RLS later rejects.
create or replace function set_my_presence(p_event_id uuid, p_presente boolean)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_member_id uuid;
begin
  select m.id
    into v_member_id
    from members m
    join events e on e.id = p_event_id
   where m.pelada_id = e.pelada_id
     and m.user_id = auth.uid();

  if v_member_id is null then
    raise exception 'não é membro desta pelada';
  end if;

  if not exists (
    select 1 from event_participants
     where event_id = p_event_id
       and member_id = v_member_id
       and status = 'confirmado'
  ) then
    raise exception 'somente jogador confirmado pode fazer check-in';
  end if;

  update event_participants
     set presente = p_presente,
         chegou_em = case
           when p_presente then coalesce(chegou_em, now())
           else null
         end
   where event_id = p_event_id
     and member_id = v_member_id;
end;
$$;

revoke execute on function set_my_presence(uuid, boolean) from anon;
grant execute on function set_my_presence(uuid, boolean) to authenticated;

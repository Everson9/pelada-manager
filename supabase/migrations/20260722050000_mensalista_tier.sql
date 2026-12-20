-- Mensalista/diarista P2+P3: per-member tier + the self-confirm RPC split.
-- Design: .specs/features/mensalista/design.md

alter table members add column if not exists tier text not null default 'diarista'
  check (tier in ('mensalista', 'diarista'));

create or replace function set_member_tier(p_pelada_id uuid, p_member_id uuid, p_tier text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if p_tier not in ('mensalista','diarista') then raise exception 'tier inválido'; end if;
  if not is_pelada_organizer(p_pelada_id) then raise exception 'sem permissão'; end if;
  update members set tier = p_tier where id = p_member_id and pelada_id = p_pelada_id;
end;
$$;
revoke all on function set_member_tier(uuid, uuid, text) from public;
grant execute on function set_member_tier(uuid, uuid, text) to authenticated;

-- set_my_status: mensalista branch resolves confirmado-vs-wait server-side,
-- and auto-promotes the next waiting mensalista when one desiste. Diarista /
-- mode-off path is byte-for-byte the same as before this migration.
create or replace function set_my_status(p_event_id uuid, p_status text)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_member uuid;
  v_pelada_id uuid;
  v_tier text;
  v_mode boolean;
  v_mens_limit int;
  v_taken int;
  v_next_member uuid;
begin
  if p_status not in ('confirmou','desistiu') then
    raise exception 'status inválido';
  end if;

  select e.pelada_id into v_pelada_id from events e where e.id = p_event_id;
  select m.id, m.tier into v_member, v_tier
    from members m where m.pelada_id = v_pelada_id and m.user_id = auth.uid();
  if v_member is null then raise exception 'não é membro desta pelada'; end if;

  select mensalista_mode, mensalista_limit into v_mode, v_mens_limit
    from peladas where id = v_pelada_id;

  if v_mode and v_tier = 'mensalista' then
    if p_status = 'desistiu' then
      insert into event_participants (event_id, member_id, status, confirmou_em, pagou_em)
      values (p_event_id, v_member, 'desistiu', null, null)
      on conflict (event_id, member_id) do update
        set status = 'desistiu', confirmou_em = null, pagou_em = null;

      select ep.member_id into v_next_member
        from event_participants ep join members m on m.id = ep.member_id
       where ep.event_id = p_event_id and m.tier = 'mensalista' and ep.status = 'confirmou'
       order by ep.confirmou_em asc limit 1;
      if v_next_member is not null then
        update event_participants set status = 'confirmado', pagou_em = coalesce(pagou_em, now())
         where event_id = p_event_id and member_id = v_next_member;
      end if;
      return;
    end if;

    select count(*) into v_taken from event_participants ep join members m on m.id = ep.member_id
     where ep.event_id = p_event_id and m.tier = 'mensalista' and ep.status = 'confirmado';
    insert into event_participants (event_id, member_id, status, confirmou_em, pagou_em)
    values (
      p_event_id, v_member,
      case when v_mens_limit is not null and v_taken < v_mens_limit then 'confirmado' else 'confirmou' end,
      now(),
      case when v_mens_limit is not null and v_taken < v_mens_limit then now() else null end
    )
    on conflict (event_id, member_id) do update
      set status = excluded.status, confirmou_em = coalesce(event_participants.confirmou_em, now()),
          pagou_em = excluded.pagou_em;
    return;
  end if;

  -- diarista / mode-off path: unchanged from 20260720020000
  insert into event_participants (event_id, member_id, status, confirmou_em)
  values (p_event_id, v_member, p_status,
          case when p_status = 'confirmou' then now() else null end)
  on conflict (event_id, member_id) do update
    set status = excluded.status,
        confirmou_em = case
          when p_status = 'confirmou' and event_participants.confirmou_em is null then now()
          when p_status = 'desistiu' then null
          else event_participants.confirmou_em end;
end;
$$;

-- Captures why a player marked themselves (or was marked) "Tô fora" — shown
-- to the diretoria alongside the status, instead of the previous silent flip.
alter table event_participants add column if not exists saida_motivo text;

drop function if exists set_my_status(uuid, text);

create or replace function set_my_status(p_event_id uuid, p_status text, p_motivo text default null)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_member uuid;
  v_pelada_id uuid;
  v_tier text;
  v_mode boolean;
  v_mens_limit int;
  v_taken int;
  v_next_member uuid;
  v_blocked boolean;
begin
  if p_status not in ('confirmou','desistiu') then raise exception 'status inválido'; end if;

  select e.pelada_id into v_pelada_id from events e where e.id = p_event_id;
  if v_pelada_id is null then raise exception 'rodada não encontrada'; end if;
  select m.id, m.tier, m.bloqueado into v_member, v_tier, v_blocked
    from members m where m.pelada_id = v_pelada_id and m.user_id = auth.uid();
  if v_member is null then raise exception 'não é membro desta pelada'; end if;
  if v_blocked then raise exception 'sua participação nesta pelada está bloqueada'; end if;

  select mensalista_mode, mensalista_limit into v_mode, v_mens_limit from peladas where id = v_pelada_id;
  if v_mode and v_tier = 'mensalista' then
    if p_status = 'desistiu' then
      insert into event_participants (event_id, member_id, status, confirmou_em, pagou_em, saida_motivo)
      values (p_event_id, v_member, 'desistiu', null, null, p_motivo)
      on conflict (event_id, member_id) do update set status = 'desistiu', confirmou_em = null, pagou_em = null, saida_motivo = p_motivo;
      select ep.member_id into v_next_member from event_participants ep join members m on m.id = ep.member_id
       where ep.event_id = p_event_id and m.tier = 'mensalista' and ep.status = 'confirmou' and not m.bloqueado
       order by ep.confirmou_em asc limit 1;
      if v_next_member is not null then
        update event_participants set status = 'confirmado', pagou_em = coalesce(pagou_em, now())
         where event_id = p_event_id and member_id = v_next_member;
      end if;
      return;
    end if;
    select count(*) into v_taken from event_participants ep join members m on m.id = ep.member_id
     where ep.event_id = p_event_id and m.tier = 'mensalista' and ep.status = 'confirmado' and not m.bloqueado;
    insert into event_participants (event_id, member_id, status, confirmou_em, pagou_em, saida_motivo)
    values (p_event_id, v_member, case when v_mens_limit is not null and v_taken < v_mens_limit then 'confirmado' else 'confirmou' end, now(), case when v_mens_limit is not null and v_taken < v_mens_limit then now() else null end, null)
    on conflict (event_id, member_id) do update
      set status = excluded.status, confirmou_em = coalesce(event_participants.confirmou_em, now()), pagou_em = excluded.pagou_em, saida_motivo = null;
    return;
  end if;
  insert into event_participants (event_id, member_id, status, confirmou_em, saida_motivo)
  values (p_event_id, v_member, p_status, case when p_status = 'confirmou' then now() else null end, case when p_status = 'desistiu' then p_motivo else null end)
  on conflict (event_id, member_id) do update
    set status = excluded.status,
        confirmou_em = case when p_status = 'confirmou' and event_participants.confirmou_em is null then now() when p_status = 'desistiu' then null else event_participants.confirmou_em end,
        saida_motivo = case when p_status = 'desistiu' then p_motivo else null end;
end;
$$;

revoke all on function set_my_status(uuid, text, text) from public;
revoke execute on function set_my_status(uuid, text, text) from anon;
grant execute on function set_my_status(uuid, text, text) to authenticated;

-- Same motivo capture for the diretoria-managed path (MemberActionsModal).
drop function if exists set_participant_status(uuid, uuid, text);

create or replace function set_participant_status(
  p_event_id uuid,
  p_member_id uuid,
  p_status text,
  p_motivo text default null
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

  insert into event_participants (event_id, member_id, status, confirmou_em, pagou_em, saida_motivo)
  values (
    p_event_id,
    p_member_id,
    p_status,
    case when p_status = 'desistiu' then null else now() end,
    case when p_status = 'confirmado' then now() else null end,
    case when p_status = 'desistiu' then p_motivo else null end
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
    end,
    saida_motivo = case when p_status = 'desistiu' then p_motivo else null end;
end;
$$;

revoke all on function set_participant_status(uuid, uuid, text, text) from public;
revoke execute on function set_participant_status(uuid, uuid, text, text) from anon;
grant execute on function set_participant_status(uuid, uuid, text, text) to authenticated;

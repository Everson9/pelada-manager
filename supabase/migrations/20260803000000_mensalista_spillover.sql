-- Two additions to modo mensalista, requested after live QA on "Pelada Teste":
--
-- 1. Spillover: when the mensalista pool is full, an overflow mensalista no
--    longer just sits capped at mensalista_limit forever — they wait
--    (status 'confirmou', ordered by confirmou_em like today), but can grab
--    an unfilled diarista slot if diarista demand hasn't used up
--    diarista_limit. One-directional only: diaristas never reclaim a
--    mensalista-reserved slot.
-- 2. `peladas.mensalista_limit_enabled` toggle: when off, the two capped
--    pools stop existing — mensalista always gets priority for the event's
--    `capacidade` (which OpenPeladaModal now shows again in this case), and
--    diarista gets whatever capacidade is left over. `mensalista_limit`/
--    `diarista_limit` columns stay intact (untouched) so turning the toggle
--    back on restores the previous caps.
--
-- Refactor: pulled "how many mensalista slots exist right now" and "promote
-- the earliest waiter if a slot opened" into two internal helpers so both
-- the mensalista-desistiu path AND the diarista-desistiu path (which can
-- now free spillover room for a waiting mensalista) share one promotion
-- rule instead of duplicating it.

alter table peladas add column if not exists mensalista_limit_enabled boolean not null default true;

-- Effective number of 'confirmado' mensalista slots for this event, or null
-- for "no cap" (mode off entirely, or limit disabled with no capacidade set).
create or replace function mensalista_effective_limit(p_pelada_id uuid, p_event_id uuid)
returns int
language plpgsql
security definer
set search_path = public
as $$
declare
  v_mode boolean;
  v_limit_enabled boolean;
  v_mens_limit int;
  v_diarista_limit int;
  v_diarista_taken int;
  v_capacidade int;
begin
  select mensalista_mode, mensalista_limit_enabled, mensalista_limit, diarista_limit
    into v_mode, v_limit_enabled, v_mens_limit, v_diarista_limit
    from peladas where id = p_pelada_id;

  if not v_mode then
    return null;
  end if;

  if v_limit_enabled then
    if v_mens_limit is null then
      return 0;
    end if;
    if v_diarista_limit is null then
      return v_mens_limit;
    end if;
    select count(*) into v_diarista_taken
      from event_participants ep join members m on m.id = ep.member_id
      where ep.event_id = p_event_id and m.tier = 'diarista'
        and ep.status in ('confirmou', 'confirmado') and not m.bloqueado;
    return v_mens_limit + greatest(0, v_diarista_limit - v_diarista_taken);
  end if;

  select capacidade into v_capacidade from events where id = p_event_id;
  return v_capacidade; -- null = sem limite
end;
$$;

revoke execute on function mensalista_effective_limit(uuid, uuid) from anon, authenticated;

-- Promotes the earliest waiting mensalista(s) into any freed slot(s). Safe
-- to call after any drop (mensalista or diarista) — no-op if nobody's
-- waiting or there's no freed capacity.
create or replace function mensalista_try_promote(p_event_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_pelada_id uuid;
  v_effective_limit int;
  v_taken int;
  v_next_member uuid;
begin
  select e.pelada_id into v_pelada_id from events e where e.id = p_event_id;
  if v_pelada_id is null then return; end if;

  v_effective_limit := mensalista_effective_limit(v_pelada_id, p_event_id);

  loop
    select count(*) into v_taken
      from event_participants ep join members m on m.id = ep.member_id
      where ep.event_id = p_event_id and m.tier = 'mensalista' and ep.status = 'confirmado' and not m.bloqueado;
    exit when v_effective_limit is not null and v_taken >= v_effective_limit;

    select ep.member_id into v_next_member
      from event_participants ep join members m on m.id = ep.member_id
      where ep.event_id = p_event_id and m.tier = 'mensalista' and ep.status = 'confirmou' and not m.bloqueado
      order by ep.confirmou_em asc limit 1;
    exit when v_next_member is null;

    update event_participants set status = 'confirmado', pagou_em = coalesce(pagou_em, now())
      where event_id = p_event_id and member_id = v_next_member;
  end loop;
end;
$$;

revoke execute on function mensalista_try_promote(uuid) from anon, authenticated;

create or replace function set_my_status(p_event_id uuid, p_status text, p_motivo text default null)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_member uuid;
  v_pelada_id uuid;
  v_tier text;
  v_mode boolean;
  v_blocked boolean;
  v_effective_limit int;
  v_taken int;
begin
  if p_status not in ('confirmou', 'desistiu') then raise exception 'status inválido'; end if;

  select e.pelada_id into v_pelada_id from events e where e.id = p_event_id;
  if v_pelada_id is null then raise exception 'rodada não encontrada'; end if;
  select m.id, m.tier, m.bloqueado into v_member, v_tier, v_blocked
    from members m where m.pelada_id = v_pelada_id and m.user_id = auth.uid();
  if v_member is null then raise exception 'não é membro desta pelada'; end if;
  if v_blocked then raise exception 'sua participação nesta pelada está bloqueada'; end if;

  select mensalista_mode into v_mode from peladas where id = v_pelada_id;

  if v_mode and v_tier = 'mensalista' then
    if p_status = 'desistiu' then
      insert into event_participants (event_id, member_id, status, confirmou_em, pagou_em, saida_motivo)
      values (p_event_id, v_member, 'desistiu', null, null, p_motivo)
      on conflict (event_id, member_id) do update set status = 'desistiu', confirmou_em = null, pagou_em = null, saida_motivo = p_motivo;

      perform mensalista_try_promote(p_event_id);
      return;
    end if;

    v_effective_limit := mensalista_effective_limit(v_pelada_id, p_event_id);
    select count(*) into v_taken
      from event_participants ep join members m on m.id = ep.member_id
      where ep.event_id = p_event_id and m.tier = 'mensalista' and ep.status = 'confirmado'
        and not m.bloqueado and ep.member_id <> v_member;

    insert into event_participants (event_id, member_id, status, confirmou_em, pagou_em, saida_motivo)
    values (
      p_event_id, v_member,
      case when v_effective_limit is null or v_taken < v_effective_limit then 'confirmado' else 'confirmou' end,
      now(),
      case when v_effective_limit is null or v_taken < v_effective_limit then now() else null end,
      null
    )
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

  -- a diarista dropping can free spillover room for a waiting mensalista
  if v_mode and v_tier = 'diarista' and p_status = 'desistiu' then
    perform mensalista_try_promote(p_event_id);
  end if;
end;
$$;

revoke execute on function set_my_status(uuid, text, text) from anon;

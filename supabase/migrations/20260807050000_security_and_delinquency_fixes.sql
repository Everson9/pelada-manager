-- Two regressions found in a full-codebase review:
--
-- 1. `notif_organizer_recipients` (added in 20260807010000) is SECURITY
--    DEFINER and never got the `revoke execute ... from anon` that every
--    other RPC gets since 20260723010000 documented why it's needed: Supabase
--    grants EXECUTE to `anon` on new functions by default, independently of
--    `public`. Anyone unauthenticated who knows a pelada_id could call it and
--    get back the owner/diretoria user_ids — the same leak class
--    `notif_recipients` was fixed for.
-- 2. `set_my_status`/`mensalista_try_promote` were rewritten in
--    20260803000000 (spillover feature) and again in 20260807020000
--    (confirmation deadline), and both rewrites dropped the
--    `inadimplente_bloqueado` check that 20260723130000 introduced. A
--    mensalista blocked for an unpaid mensalidade can currently confirm and
--    be auto-promoted into a paid slot again, bypassing the billing gate.

revoke execute on function notif_organizer_recipients(uuid) from anon, authenticated;
revoke execute on function sync_monthly_delinquency(uuid) from anon;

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
      where ep.event_id = p_event_id and m.tier = 'mensalista' and ep.status = 'confirmado'
        and not m.bloqueado and not m.inadimplente_bloqueado;
    exit when v_effective_limit is not null and v_taken >= v_effective_limit;

    select ep.member_id into v_next_member
      from event_participants ep join members m on m.id = ep.member_id
      join events e on e.id = ep.event_id
      where ep.event_id = p_event_id and m.tier = 'mensalista' and ep.status = 'confirmou'
        and not m.bloqueado and not m.inadimplente_bloqueado
        and (e.corte_pagamento is null or ep.confirmou_em < e.corte_pagamento)
      order by ep.confirmou_em asc limit 1;
    exit when v_next_member is null;

    update event_participants set status = 'confirmado', pagou_em = coalesce(pagou_em, now())
      where event_id = p_event_id and member_id = v_next_member;
  end loop;
end;
$$;

create or replace function set_my_status(p_event_id uuid, p_status text, p_motivo text default null)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_member uuid;
  v_pelada_id uuid;
  v_tier text;
  v_mode boolean;
  v_blocked boolean;
  v_inadimplente boolean;
  v_effective_limit int;
  v_taken int;
  v_deadline timestamptz;
  v_on_time boolean;
begin
  if p_status not in ('confirmou', 'desistiu') then raise exception 'status inválido'; end if;
  select e.pelada_id, e.corte_pagamento into v_pelada_id, v_deadline from events e where e.id = p_event_id;
  if v_pelada_id is null then raise exception 'rodada não encontrada'; end if;
  select m.id, m.tier, m.bloqueado, m.inadimplente_bloqueado
    into v_member, v_tier, v_blocked, v_inadimplente
    from members m where m.pelada_id = v_pelada_id and m.user_id = auth.uid();
  if v_member is null then raise exception 'não é membro desta pelada'; end if;
  if v_blocked then raise exception 'sua participação nesta pelada está bloqueada'; end if;
  select mensalista_mode into v_mode from peladas where id = v_pelada_id;

  if v_mode and v_tier = 'mensalista' and p_status = 'confirmou' and v_inadimplente then
    raise exception 'mensalidade vencida sem baixa da diretoria; envie o comprovante e aguarde a confirmação';
  end if;

  if v_mode and v_tier = 'mensalista' then
    if p_status = 'desistiu' then
      insert into event_participants (event_id, member_id, status, confirmou_em, pagou_em, saida_motivo)
      values (p_event_id, v_member, 'desistiu', null, null, p_motivo)
      on conflict (event_id, member_id) do update set status = 'desistiu', confirmou_em = null, pagou_em = null, saida_motivo = p_motivo;
      perform mensalista_try_promote(p_event_id);
      return;
    end if;
    v_on_time := v_deadline is null or now() < v_deadline;
    v_effective_limit := mensalista_effective_limit(v_pelada_id, p_event_id);
    select count(*) into v_taken from event_participants ep join members m on m.id = ep.member_id
      where ep.event_id = p_event_id and m.tier = 'mensalista' and ep.status = 'confirmado'
        and not m.bloqueado and not m.inadimplente_bloqueado and ep.member_id <> v_member;
    insert into event_participants (event_id, member_id, status, confirmou_em, pagou_em, saida_motivo)
    values (p_event_id, v_member,
      case when v_on_time and (v_effective_limit is null or v_taken < v_effective_limit) then 'confirmado' else 'confirmou' end,
      now(), case when v_on_time and (v_effective_limit is null or v_taken < v_effective_limit) then now() else null end, null)
    on conflict (event_id, member_id) do update set status = excluded.status,
      confirmou_em = coalesce(event_participants.confirmou_em, now()), pagou_em = excluded.pagou_em, saida_motivo = null;
    return;
  end if;
  insert into event_participants (event_id, member_id, status, confirmou_em, saida_motivo)
  values (p_event_id, v_member, p_status, case when p_status = 'confirmou' then now() else null end, case when p_status = 'desistiu' then p_motivo else null end)
  on conflict (event_id, member_id) do update set status = excluded.status,
    confirmou_em = case when p_status = 'confirmou' and event_participants.confirmou_em is null then now() when p_status = 'desistiu' then null else event_participants.confirmou_em end,
    saida_motivo = case when p_status = 'desistiu' then p_motivo else null end;
  if v_mode and v_tier = 'diarista' and p_status = 'desistiu' then perform mensalista_try_promote(p_event_id); end if;
end;
$$;

revoke execute on function set_my_status(uuid, text, text) from anon;

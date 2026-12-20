-- Bug found live-testing "Aposentados FC": mensalista confirming after
-- `events.corte_pagamento` stayed stuck as 'confirmou' (waitlist) instead of
-- 'confirmado', requiring the diretoria to manually promote them minutes
-- later. `corte_pagamento` is the per-round payment deadline for DIARISTA
-- (who pay per game) — mensalista already pays monthly and was never
-- supposed to depend on it. `src/lib/confirmation.ts`'s
-- `orderConfirmedWithTiers` already documents this intent client-side
-- ("mensalistas... never lose priority to a diarista or to corte_pagamento"),
-- but `set_my_status`/`mensalista_try_promote` (20260807020000) gated the
-- server-side auto-confirm on it anyway — client and server disagreed.
--
-- Fix: drop the deadline check from both functions. Capacity
-- (mensalista_effective_limit), inadimplente_bloqueado and bloqueado checks
-- are untouched — a mensalista still only auto-confirms if a slot is free
-- and they're not delinquent/blocked.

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
      where ep.event_id = p_event_id and m.tier = 'mensalista' and ep.status = 'confirmou'
        and not m.bloqueado and not m.inadimplente_bloqueado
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
begin
  if p_status not in ('confirmou', 'desistiu') then raise exception 'status inválido'; end if;
  select e.pelada_id into v_pelada_id from events e where e.id = p_event_id;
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
    v_effective_limit := mensalista_effective_limit(v_pelada_id, p_event_id);
    select count(*) into v_taken from event_participants ep join members m on m.id = ep.member_id
      where ep.event_id = p_event_id and m.tier = 'mensalista' and ep.status = 'confirmado'
        and not m.bloqueado and not m.inadimplente_bloqueado and ep.member_id <> v_member;
    insert into event_participants (event_id, member_id, status, confirmou_em, pagou_em, saida_motivo)
    values (p_event_id, v_member,
      case when v_effective_limit is null or v_taken < v_effective_limit then 'confirmado' else 'confirmou' end,
      now(), case when v_effective_limit is null or v_taken < v_effective_limit then now() else null end, null)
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

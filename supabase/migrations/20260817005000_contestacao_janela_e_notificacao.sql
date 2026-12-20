-- Duas lacunas achadas ao revisar o fluxo de aprovação (2026-08-17, pedido
-- do dono): contestação nunca expira, e a notificação de "alguém contestou"
-- não leva a diretoria pra rodada certa.

-- 1) Contestação só pode ser enviada dentro da mesma janela do Tribunal
-- (pelada_history.voting_closes_at) — mesmo prazo que já existe pra votar.
-- Aprovar/recusar (resolve_stat_contestation) NÃO é limitado por tempo: a
-- diretoria pode estar ocupada e revisar depois, só quem ENVIA precisa
-- respeitar o prazo.
create or replace function submit_stat_contestation(p_history_id uuid, p_changes jsonb)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_pelada_id uuid;
  v_member_id uuid;
  v_enabled boolean;
  v_voting_closes_at timestamptz;
  v_allowed_keys text[] := array['gols_dia', 'assistencias_dia', 'faltas_dia', 'desarmes_dia', 'defesas_dificeis_dia', 'defesas_dia', 'dribles_dia'];
  v_key text;
begin
  select pelada_id, voting_closes_at into v_pelada_id, v_voting_closes_at from pelada_history where id = p_history_id;
  if v_pelada_id is null then
    raise exception 'rodada não encontrada';
  end if;
  if v_voting_closes_at is not null and now() > v_voting_closes_at then
    raise exception 'a janela do Tribunal desta rodada já fechou — não dá mais pra contestar';
  end if;

  select contestar_stats_enabled into v_enabled from peladas where id = v_pelada_id;
  if coalesce(v_enabled, true) = false then
    raise exception 'contestação de estatísticas está desativada nessa pelada';
  end if;

  select m.id into v_member_id
    from members m where m.pelada_id = v_pelada_id and m.user_id = auth.uid();
  if v_member_id is null then
    raise exception 'você não é membro desta pelada';
  end if;

  if not exists (
    select 1 from pelada_history_participants
    where history_id = p_history_id and member_id = v_member_id
  ) then
    raise exception 'você não jogou esta rodada';
  end if;

  if p_changes is null or p_changes = '{}'::jsonb then
    raise exception 'nada pra contestar';
  end if;

  for v_key in select jsonb_object_keys(p_changes) loop
    if not (v_key = any(v_allowed_keys)) then
      raise exception 'campo inválido: %', v_key;
    end if;
    if jsonb_typeof(p_changes -> v_key) != 'number' or (p_changes ->> v_key)::numeric < 0 then
      raise exception 'valor inválido pra %', v_key;
    end if;
  end loop;

  delete from stat_contestations
    where history_id = p_history_id and member_id = v_member_id and status = 'pending';

  insert into stat_contestations (history_id, pelada_id, member_id, changes)
  values (p_history_id, v_pelada_id, v_member_id, p_changes);
end;
$$;

-- 2) A notificação passa a carregar o `event_id` do evento arquivado dessa
-- rodada — `notifications.event_id` já existe (usado por outros tipos), só
-- não era preenchido aqui. O cliente usa isso pra achar o `historyId` local
-- (`state.history.find(h => h.eventId === ...)`) e abrir direto em
-- /mercado/contestar?historyId=..., em vez de cair numa tela genérica.
create or replace function trg_notify_on_stat_contestation()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_member_name text;
  v_event_id uuid;
  v_title text;
  v_body text;
  r record;
begin
  begin
    select name into v_member_name from members where id = new.member_id;
    select event_id into v_event_id from pelada_history where id = new.history_id;
    v_title := 'Contestação de estatística';
    v_body := coalesce(v_member_name, 'Alguém') || ' contestou os dados da rodada — dá uma olhada no Tribunal da Pelada.';
    for r in
      select user_id from members
        where pelada_id = new.pelada_id and user_id is not null
          and (
            exists (select 1 from peladas p where p.id = new.pelada_id and p.owner_id = user_id)
            or exists (select 1 from pelada_organizers o where o.pelada_id = new.pelada_id and o.user_id = user_id)
          )
    loop
      insert into notifications (user_id, pelada_id, event_id, type, title, body)
      values (r.user_id, new.pelada_id, v_event_id, 'stat_contestation', v_title, v_body);
      perform notif_fire_push(r.user_id, v_title, v_body);
    end loop;
  exception when others then
    raise warning 'trg_notify_on_stat_contestation failed: %', sqlerrm;
  end;
  return new;
end;
$$;

revoke all on function submit_stat_contestation(uuid, jsonb) from public;
revoke execute on function submit_stat_contestation(uuid, jsonb) from anon;
grant execute on function submit_stat_contestation(uuid, jsonb) to authenticated;

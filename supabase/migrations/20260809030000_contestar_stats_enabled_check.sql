-- Server-side enforcement of the "Contestar meus dados" toggle (defense in
-- depth — the client already hides the menu item/form when it's off).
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
  v_allowed_keys text[] := array['gols_dia', 'assistencias_dia', 'faltas_dia', 'desarmes_dia', 'defesas_dificeis_dia'];
  v_key text;
begin
  select pelada_id into v_pelada_id from pelada_history where id = p_history_id;
  if v_pelada_id is null then
    raise exception 'rodada não encontrada';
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

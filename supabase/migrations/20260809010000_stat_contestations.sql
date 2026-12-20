-- "Contestar meus dados" (Fase 4): a member can propose corrected stats for
-- their own row in a finished round's history; dono/diretoria approves or
-- rejects. Approving writes the new values into pelada_history_participants.
-- Only the 5 real per-round stat columns that table actually has —
-- gols/assistencias/faltas/desarmes/defesas_dificeis — are contestable.

create table stat_contestations (
  id uuid primary key default gen_random_uuid(),
  history_id uuid not null references pelada_history(id) on delete cascade,
  pelada_id uuid not null references peladas(id) on delete cascade,
  member_id uuid not null references members(id) on delete cascade,
  -- Requested NEW absolute values, only for the fields being contested —
  -- e.g. {"gols_dia": 3, "faltas_dia": 0}. Never touches fields not listed.
  changes jsonb not null,
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  created_at timestamptz not null default now(),
  resolved_at timestamptz,
  resolved_by uuid references auth.users(id)
);

create index stat_contestations_history_idx on stat_contestations(history_id);
create index stat_contestations_pelada_pending_idx on stat_contestations(pelada_id) where status = 'pending';

alter table stat_contestations enable row level security;

-- A member reads their own contestations; dono/diretoria reads every
-- contestation for peladas they organize (to review/resolve).
create policy "read own or organizer" on stat_contestations for select
  using (
    exists (select 1 from members m where m.id = member_id and m.user_id = auth.uid())
    or is_pelada_organizer(pelada_id)
  );

-- Resolves member_id from auth.uid() server-side (not trusted from the
-- client) and validates the round/member actually match before inserting —
-- same reasoning as submit_vote/submit_veto's RPC-only write path.
create or replace function submit_stat_contestation(p_history_id uuid, p_changes jsonb)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_pelada_id uuid;
  v_member_id uuid;
  v_allowed_keys text[] := array['gols_dia', 'assistencias_dia', 'faltas_dia', 'desarmes_dia', 'defesas_dificeis_dia'];
  v_key text;
begin
  select pelada_id into v_pelada_id from pelada_history where id = p_history_id;
  if v_pelada_id is null then
    raise exception 'rodada não encontrada';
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

  -- One pending contestation per member per round — resubmitting replaces it
  -- instead of piling up duplicates the organizer would have to sort through.
  delete from stat_contestations
    where history_id = p_history_id and member_id = v_member_id and status = 'pending';

  insert into stat_contestations (history_id, pelada_id, member_id, changes)
  values (p_history_id, v_pelada_id, v_member_id, p_changes);
end;
$$;

revoke all on function submit_stat_contestation(uuid, jsonb) from public;
grant execute on function submit_stat_contestation(uuid, jsonb) to authenticated;
revoke execute on function submit_stat_contestation(uuid, jsonb) from anon;

-- Organizer-only. Approving writes the requested values into
-- pelada_history_participants for that member/round.
create or replace function resolve_stat_contestation(p_id uuid, p_approve boolean)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_contestation record;
  v_key text;
begin
  select * into v_contestation from stat_contestations where id = p_id;
  if v_contestation is null then
    raise exception 'contestação não encontrada';
  end if;
  if not is_pelada_organizer(v_contestation.pelada_id) then
    raise exception 'sem permissão';
  end if;
  if v_contestation.status != 'pending' then
    raise exception 'contestação já foi resolvida';
  end if;

  if p_approve then
    for v_key in select jsonb_object_keys(v_contestation.changes) loop
      execute format(
        'update pelada_history_participants set %I = $1 where history_id = $2 and member_id = $3',
        v_key
      ) using (v_contestation.changes ->> v_key)::integer, v_contestation.history_id, v_contestation.member_id;
    end loop;
  end if;

  update stat_contestations
    set status = case when p_approve then 'approved' else 'rejected' end,
        resolved_at = now(),
        resolved_by = auth.uid()
    where id = p_id;
end;
$$;

revoke all on function resolve_stat_contestation(uuid, boolean) from public;
grant execute on function resolve_stat_contestation(uuid, boolean) to authenticated;
revoke execute on function resolve_stat_contestation(uuid, boolean) from anon;

alter table notifications drop constraint if exists notifications_type_check;
alter table notifications add constraint notifications_type_check check (
  type in (
    'confirmation', 'round_opened', 'round_cancelled', 'payment_reminder',
    'monthly_payment_open', 'monthly_due_reminder', 'monthly_payment_overdue',
    'round_finished', 'round_postponed', 'round_local_changed',
    'confirmation_deadline_reminder', 'arrival', 'payment_confirmed',
    'round_started', 'mural_post', 'birthday', 'mercado_results',
    'stat_contestation'
  )
);

-- Notifies dono/diretoria when a member submits a contestation.
create or replace function trg_notify_on_stat_contestation()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_member_name text;
  v_title text;
  v_body text;
  r record;
begin
  begin
    select name into v_member_name from members where id = new.member_id;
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
      insert into notifications (user_id, pelada_id, type, title, body)
      values (r.user_id, new.pelada_id, 'stat_contestation', v_title, v_body);
      perform notif_fire_push(r.user_id, v_title, v_body);
    end loop;
  exception when others then
    raise warning 'trg_notify_on_stat_contestation failed: %', sqlerrm;
  end;
  return new;
end;
$$;

create trigger notify_on_stat_contestation
  after insert on stat_contestations
  for each row execute function trg_notify_on_stat_contestation();

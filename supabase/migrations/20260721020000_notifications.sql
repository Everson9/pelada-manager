-- M2.6b (P1): in-app notification feed. Spec/design/tasks in
-- .specs/features/m2.6b-notifications/{spec,design,tasks}.md.
--
-- Notifications are written ONLY by the trigger functions and the
-- check_payment_reminders() RPC below — never directly by client code (same
-- "no client insert policy" trust boundary as pelada_votes/pelada_history).

create table if not exists notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  pelada_id uuid not null references peladas(id) on delete cascade,
  event_id uuid references events(id) on delete set null,
  type text not null check (type in ('confirmation', 'round_opened', 'payment_reminder')),
  title text not null,
  body text not null,
  created_at timestamptz not null default now(),
  read_at timestamptz
);

create index if not exists notifications_user_id_created_at_idx
  on notifications(user_id, created_at desc);

alter table notifications enable row level security;

create policy "read own notifications" on notifications for select
  using (user_id = auth.uid());
create policy "mark own notifications read" on notifications for update
  using (user_id = auth.uid())
  with check (user_id = auth.uid());
-- No insert/delete policy for authenticated clients — only SECURITY DEFINER
-- functions below write here.

alter table events add column if not exists reminder_sent_at timestamptz;

-- T2: recipient resolution + trigger functions --------------------------------

-- Shared by both triggers: every member of a pelada with a linked account,
-- excluding one actor. Returns (user_id, is_organizer) so callers can pick
-- role-differentiated copy without a second query.
create or replace function notif_recipients(p_pelada_id uuid, p_exclude_user_id uuid)
returns table(user_id uuid, is_organizer boolean)
language sql
stable
as $$
  select m.user_id,
    (
      exists (select 1 from peladas p where p.id = p_pelada_id and p.owner_id = m.user_id)
      or exists (
        select 1 from pelada_organizers o
        where o.pelada_id = p_pelada_id and o.user_id = m.user_id
      )
    ) as is_organizer
  from members m
  where m.pelada_id = p_pelada_id
    and m.user_id is not null
    and m.user_id <> p_exclude_user_id;
$$;

create or replace function trg_notify_on_confirmation()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_pelada_id uuid;
  v_actor_user_id uuid;
  v_actor_name text;
  v_confirmed_count int;
  v_capacidade int;
  r record;
begin
  if old.status is not distinct from new.status then
    return new;
  end if;
  if new.status not in ('confirmou', 'confirmado') then
    return new;
  end if;

  begin
    select e.pelada_id, e.capacidade into v_pelada_id, v_capacidade
    from events e where e.id = new.event_id;
    if v_pelada_id is null then return new; end if;

    select m.user_id, m.name into v_actor_user_id, v_actor_name
    from members m where m.id = new.member_id;
    if v_actor_user_id is null then return new; end if;

    select count(*) into v_confirmed_count
    from event_participants
    where event_id = new.event_id and status in ('confirmou', 'confirmado');

    for r in select * from notif_recipients(v_pelada_id, v_actor_user_id) loop
      insert into notifications (user_id, pelada_id, event_id, type, title, body)
      values (
        r.user_id,
        v_pelada_id,
        new.event_id,
        'confirmation',
        'Nova confirmação',
        case
          when r.is_organizer and v_capacidade is not null then
            v_actor_name || ' confirmou — ' || v_confirmed_count || '/' || v_capacidade || ' vagas'
          when r.is_organizer then
            v_actor_name || ' confirmou — ' || v_confirmed_count || ' confirmado(s)'
          else
            v_actor_name || ' confirmou presença'
        end
      );
    end loop;
  exception when others then
    -- Never let a notification failure roll back the status change itself.
    raise warning 'trg_notify_on_confirmation failed: %', sqlerrm;
  end;

  return new;
end;
$$;

drop trigger if exists notify_on_confirmation on event_participants;
create trigger notify_on_confirmation
  after update on event_participants
  for each row execute function trg_notify_on_confirmation();

create or replace function trg_notify_on_round_opened()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_opener_user_id uuid;
  r record;
begin
  if old.status is not distinct from 'aberta' or new.status is distinct from 'aberta' then
    return new;
  end if;

  begin
    -- Best-effort actor attribution: whichever organizer's session performed
    -- this write. If unavailable (e.g. no session context), still notify
    -- everyone rather than skip the trigger.
    v_opener_user_id := auth.uid();

    for r in select * from notif_recipients(new.pelada_id, coalesce(v_opener_user_id, '00000000-0000-0000-0000-000000000000'::uuid)) loop
      insert into notifications (user_id, pelada_id, event_id, type, title, body)
      values (
        r.user_id,
        new.pelada_id,
        new.id,
        'round_opened',
        'Pelada aberta',
        'A diretoria abriu a pelada — confirme sua presença.'
      );
    end loop;
  exception when others then
    raise warning 'trg_notify_on_round_opened failed: %', sqlerrm;
  end;

  return new;
end;
$$;

drop trigger if exists notify_on_round_opened on events;
create trigger notify_on_round_opened
  after update on events
  for each row execute function trg_notify_on_round_opened();

-- T3: payment-reminder RPC, client-triggered (no pg_cron) ---------------------

create or replace function check_payment_reminders()
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  ev record;
  r record;
begin
  for ev in
    select id, pelada_id, corte_pagamento
    from events
    where corte_pagamento is not null
      and reminder_sent_at is null
      and now() >= corte_pagamento - interval '5 hours'
      and now() < corte_pagamento
  loop
    begin
      for r in
        select m.user_id
        from event_participants ep
        join members m on m.id = ep.member_id
        where ep.event_id = ev.id
          and ep.status = 'confirmou'
          and m.user_id is not null
      loop
        insert into notifications (user_id, pelada_id, event_id, type, title, body)
        values (
          r.user_id,
          ev.pelada_id,
          ev.id,
          'payment_reminder',
          'Corte de pagamento chegando',
          'Você confirmou mas ainda não pagou — pague logo pra não perder a vaga.'
        );
      end loop;

      update events set reminder_sent_at = now() where id = ev.id;
    exception when others then
      raise warning 'check_payment_reminders failed for event %: %', ev.id, sqlerrm;
    end;
  end loop;
end;
$$;

revoke all on function check_payment_reminders() from public;
grant execute on function check_payment_reminders() to authenticated;

-- M2.6b (P2): wire the existing in-app notification triggers/RPC to also
-- fire a best-effort web push via pg_net -> send-push Edge Function.
-- Spec/design/tasks in .specs/features/m2.6b-notifications/{spec,design,tasks}.md.

create extension if not exists pg_net with schema extensions;

-- The Edge Function requires a valid JWT; the service_role key it needs is
-- stored in Supabase Vault (never in a migration file / git), inserted once
-- via `select vault.create_secret(<key>, 'service_role_key')` outside this
-- migration. notif_fire_push reads it from vault.decrypted_secrets at call
-- time so the actual secret never appears in source control.
create or replace function notif_fire_push(p_user_id uuid, p_title text, p_body text)
returns void
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_service_key text;
begin
  select decrypted_secret into v_service_key
  from vault.decrypted_secrets where name = 'service_role_key';

  if v_service_key is null then
    raise warning 'notif_fire_push: service_role_key not set in vault, skipping push';
    return;
  end if;

  perform net.http_post(
    url := 'https://SEU-PROJETO.supabase.co/functions/v1/send-push',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization', 'Bearer ' || v_service_key
    ),
    body := jsonb_build_object('user_id', p_user_id, 'title', p_title, 'body', p_body)
  );
exception when others then
  -- Best-effort: a push-firing failure must never affect the notifications
  -- row already committed by the caller.
  raise warning 'notif_fire_push failed: %', sqlerrm;
end;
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
  v_title text;
  v_body text;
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

    v_title := 'Nova confirmação';

    for r in select * from notif_recipients(v_pelada_id, v_actor_user_id) loop
      v_body := case
        when r.is_organizer and v_capacidade is not null then
          v_actor_name || ' confirmou — ' || v_confirmed_count || '/' || v_capacidade || ' vagas'
        when r.is_organizer then
          v_actor_name || ' confirmou — ' || v_confirmed_count || ' confirmado(s)'
        else
          v_actor_name || ' confirmou presença'
      end;

      insert into notifications (user_id, pelada_id, event_id, type, title, body)
      values (r.user_id, v_pelada_id, new.event_id, 'confirmation', v_title, v_body);

      perform notif_fire_push(r.user_id, v_title, v_body);
    end loop;
  exception when others then
    -- Never let a notification failure roll back the status change itself.
    raise warning 'trg_notify_on_confirmation failed: %', sqlerrm;
  end;

  return new;
end;
$$;

create or replace function trg_notify_on_round_opened()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_opener_user_id uuid;
  v_title text;
  v_body text;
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
    v_title := 'Pelada aberta';
    v_body := 'A diretoria abriu a pelada — confirme sua presença.';

    for r in select * from notif_recipients(new.pelada_id, coalesce(v_opener_user_id, '00000000-0000-0000-0000-000000000000'::uuid)) loop
      insert into notifications (user_id, pelada_id, event_id, type, title, body)
      values (r.user_id, new.pelada_id, new.id, 'round_opened', v_title, v_body);

      perform notif_fire_push(r.user_id, v_title, v_body);
    end loop;
  exception when others then
    raise warning 'trg_notify_on_round_opened failed: %', sqlerrm;
  end;

  return new;
end;
$$;

create or replace function check_payment_reminders()
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  ev record;
  r record;
  v_title text;
  v_body text;
begin
  v_title := 'Corte de pagamento chegando';
  v_body := 'Você confirmou mas ainda não pagou — pague logo pra não perder a vaga.';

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
        values (r.user_id, ev.pelada_id, ev.id, 'payment_reminder', v_title, v_body);

        perform notif_fire_push(r.user_id, v_title, v_body);
      end loop;

      update events set reminder_sent_at = now() where id = ev.id;
    exception when others then
      raise warning 'check_payment_reminders failed for event %: %', ev.id, sqlerrm;
    end;
  end loop;
end;
$$;

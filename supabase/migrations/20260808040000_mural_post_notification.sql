-- Notifies every other member of the pelada when the diretoria/dono posts a
-- new aviso no Mural. Same pattern as trg_notify_on_round_started: a plain
-- AFTER INSERT trigger on pelada_posts, notif_recipients() excludes the
-- author. RLS already restricts who can insert into pelada_posts to
-- organizers (see 20260731010000_pelada_posts.sql) — this trigger doesn't
-- need to re-check that.
alter table notifications drop constraint if exists notifications_type_check;
alter table notifications add constraint notifications_type_check check (
  type in (
    'confirmation', 'round_opened', 'round_cancelled', 'payment_reminder',
    'monthly_payment_open', 'monthly_due_reminder', 'monthly_payment_overdue',
    'round_finished', 'round_postponed', 'round_local_changed',
    'confirmation_deadline_reminder', 'arrival', 'payment_confirmed',
    'round_started', 'mural_post', 'birthday'
  )
);

create or replace function trg_notify_on_mural_post()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_author_user_id uuid;
  v_title text;
  v_body text;
  r record;
begin
  begin
    select user_id into v_author_user_id from members where id = new.author_member_id;
    v_title := 'Novo aviso no mural';
    v_body := case when length(new.texto) > 120 then left(new.texto, 117) || '...' else new.texto end;

    for r in select * from notif_recipients(new.pelada_id, coalesce(v_author_user_id, '00000000-0000-0000-0000-000000000000'::uuid)) loop
      insert into notifications (user_id, pelada_id, type, title, body)
      values (r.user_id, new.pelada_id, 'mural_post', v_title, v_body);
      perform notif_fire_push(r.user_id, v_title, v_body);
    end loop;
  exception when others then
    raise warning 'trg_notify_on_mural_post failed: %', sqlerrm;
  end;

  return new;
end;
$$;

drop trigger if exists notify_on_mural_post on pelada_posts;
create trigger notify_on_mural_post
  after insert on pelada_posts
  for each row execute function trg_notify_on_mural_post();

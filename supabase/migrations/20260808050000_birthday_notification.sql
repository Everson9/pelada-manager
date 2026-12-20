-- Notifies every other member of a pelada when a teammate's birthday
-- (profiles.nascimento, account-level) falls on today. Same opportunistic
-- per-refresh pattern as check_payment_reminders/check_mercado_results — no
-- pg_cron in this codebase. Keyed by (member_id, year) — a member belongs
-- to a pelada via one `members` row, so this also naturally re-fires once
-- per pelada per year if the same person plays in more than one.
create table if not exists birthday_notification_log (
  member_id uuid not null references members(id) on delete cascade,
  year int not null,
  created_at timestamptz not null default now(),
  primary key (member_id, year)
);
alter table birthday_notification_log enable row level security;

create or replace function check_birthdays()
returns void language plpgsql security definer set search_path = public as $$
declare
  v_today date := timezone('America/Recife', now())::date;
  v_year int := extract(year from v_today)::int;
  member_row record;
  v_log_member uuid;
  v_title text;
  v_body text;
  r record;
begin
  for member_row in
    select m.id, m.pelada_id, m.name, m.user_id
      from members m
      join profiles p on p.id = m.user_id
     where m.user_id is not null
       and p.nascimento is not null
       and extract(month from p.nascimento) = extract(month from v_today)
       and extract(day from p.nascimento) = extract(day from v_today)
  loop
    v_log_member := null;
    insert into birthday_notification_log (member_id, year) values (member_row.id, v_year)
      on conflict do nothing returning member_id into v_log_member;
    if v_log_member is null then continue; end if;

    v_title := 'Aniversário hoje 🎉';
    v_body := member_row.name || ' faz aniversário hoje! Manda um parabéns.';
    for r in select * from notif_recipients(member_row.pelada_id, member_row.user_id) loop
      insert into notifications (user_id, pelada_id, type, title, body)
      values (r.user_id, member_row.pelada_id, 'birthday', v_title, v_body);
      perform notif_fire_push(r.user_id, v_title, v_body);
    end loop;
  end loop;
end;
$$;

revoke all on function check_birthdays() from public;
revoke execute on function check_birthdays() from anon;
grant execute on function check_birthdays() to authenticated;

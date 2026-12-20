-- Bug: members.name was written ONCE, at join time (claim_pelada_invites /
-- join_pelada_by_code), from the email local-part (split_part(email,'@',1))
-- — e.g. "titilipe7" from contato@exemplo.com — and never touched again.
-- Setting a real apelido later in ProfileModal never propagated to the
-- members rows that every screen actually displays (roster, matchday,
-- birthdays, notifications...). Confirmed live: 6 of the current accounts
-- have a profiles.apelido that doesn't match their members.name.
--
-- members has `unique (pelada_id, name)` — two members of the SAME pelada
-- picking the same apelido is possible (nothing stops it today) and would
-- break a naive bulk UPDATE. Every write below is done per-row with its own
-- exception handler so one collision in one pelada never blocks the sync
-- for the account's other peladas, and never fails the profile save itself.

create or replace function sync_member_name_from_profile()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  r record;
begin
  if new.apelido is null or new.apelido = '' or new.apelido is not distinct from old.apelido then
    return new;
  end if;
  for r in select id from members where user_id = new.id loop
    begin
      update members set name = new.apelido where id = r.id;
    exception when unique_violation then
      -- Another member of that same pelada already has this apelido as
      -- their name — leave that one row alone rather than fail the whole
      -- profile update.
      raise warning 'sync_member_name_from_profile: name collision on member %, skipped', r.id;
    end;
  end loop;
  return new;
end;
$$;

drop trigger if exists sync_member_name on profiles;
create trigger sync_member_name
  after update on profiles
  for each row execute function sync_member_name_from_profile();

-- New joins prefer an apelido the account already has (set up their profile
-- before joining), falling back to the email prefix only when there's
-- genuinely nothing better yet.
create or replace function claim_pelada_invites()
returns void language plpgsql security definer set search_path = public as $$
declare
  v_email text;
  v_display_name text;
  inv record;
begin
  select email into v_email from auth.users where id = auth.uid();
  if v_email is null then return; end if;
  select apelido into v_display_name from profiles where id = auth.uid();
  v_display_name := coalesce(nullif(v_display_name, ''), split_part(v_email, '@', 1));
  for inv in select * from pelada_invites where lower(email) = lower(v_email) loop
    insert into members (pelada_id, user_id, name)
    values (inv.pelada_id, auth.uid(), v_display_name)
    on conflict (pelada_id, user_id) where user_id is not null do nothing;
    delete from pelada_invites where id = inv.id;
  end loop;
end;
$$;

create or replace function join_pelada_by_code(p_code text)
returns peladas language plpgsql security definer set search_path = public as $$
declare
  target peladas;
  v_email text;
  v_display_name text;
begin
  select * into target from peladas where invite_code = p_code;
  if target.id is null then raise exception 'Código de convite inválido'; end if;
  select email into v_email from auth.users where id = auth.uid();
  select apelido into v_display_name from profiles where id = auth.uid();
  v_display_name := coalesce(nullif(v_display_name, ''), split_part(v_email, '@', 1), 'jogador');
  insert into members (pelada_id, user_id, name)
  values (target.id, auth.uid(), v_display_name)
  on conflict (pelada_id, user_id) where user_id is not null do nothing;
  return target;
end;
$$;

-- One-time backfill for accounts already affected (6 confirmed live),
-- per-row so one name collision doesn't abort the rest.
do $$
declare
  r record;
begin
  for r in
    select m.id as member_id, p.apelido
    from members m
    join profiles p on p.id = m.user_id
    where p.apelido is not null and p.apelido <> '' and m.name is distinct from p.apelido
  loop
    begin
      update members set name = r.apelido where id = r.member_id;
    exception when unique_violation then
      raise warning 'backfill sync_member_name: collision on member %, skipped', r.member_id;
    end;
  end loop;
end;
$$;

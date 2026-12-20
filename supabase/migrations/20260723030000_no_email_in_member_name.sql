-- Follow-up: the fallback used when a new member has no apelido yet was
-- still split_part(email, '@', 1) — the account's email handle, visible to
-- the whole pelada in roster/matchday/notifications until they complete
-- profile setup. Mandatory first-login setup closes that window fast, but
-- there's no reason to expose even a fragment of someone's email in the
-- meantime. Generic placeholder instead — never derived from email.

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
  v_display_name := coalesce(nullif(v_display_name, ''), 'Novo jogador');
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
  v_display_name text;
begin
  select * into target from peladas where invite_code = p_code;
  if target.id is null then raise exception 'Código de convite inválido'; end if;
  select apelido into v_display_name from profiles where id = auth.uid();
  v_display_name := coalesce(nullif(v_display_name, ''), 'Novo jogador');
  insert into members (pelada_id, user_id, name)
  values (target.id, auth.uid(), v_display_name)
  on conflict (pelada_id, user_id) where user_id is not null do nothing;
  return target;
end;
$$;

-- Backfill: any member row still carrying an email-shaped name (i.e. it
-- matches the local-part of that account's own email — the old fallback's
-- exact output) and no apelido yet either. Anyone with a real apelido was
-- already fixed by the previous migration.
do $$
declare
  r record;
begin
  for r in
    select m.id as member_id
    from members m
    join auth.users u on u.id = m.user_id
    left join profiles p on p.id = m.user_id
    where (p.apelido is null or p.apelido = '')
      and m.name = split_part(u.email, '@', 1)
  loop
    begin
      update members set name = 'Novo jogador' where id = r.member_id;
    exception when unique_violation then
      raise warning 'no_email_in_member_name backfill: collision on member %, skipped', r.member_id;
    end;
  end loop;
end;
$$;

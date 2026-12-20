-- Achado revisando o convite (2026-08-20, preocupação do dono): convite por
-- email antes juntava a pessoa na pelada AUTOMATICAMENTE no login seguinte
-- (claim_pelada_invites) — dono/diretoria digitava qualquer email e a pessoa
-- virava membro sem escolher nada. Substitui por fluxo de consentimento:
-- listar convites pendentes, e só entrar de fato quando o convidado aceitar.
drop function if exists claim_pelada_invites();

create or replace function list_my_pending_invites()
returns table (id uuid, pelada_id uuid, pelada_name text, invited_at timestamptz)
language plpgsql security definer set search_path = public as $$
declare
  v_email text;
begin
  select email into v_email from auth.users where id = auth.uid();
  if v_email is null then return; end if;
  return query
    select pi.id, pi.pelada_id, p.name, pi.created_at
    from pelada_invites pi
    join peladas p on p.id = pi.pelada_id
    where lower(pi.email) = lower(v_email);
end;
$$;
revoke all on function list_my_pending_invites() from public;
grant execute on function list_my_pending_invites() to authenticated;

create or replace function accept_pelada_invite(p_invite_id uuid)
returns peladas language plpgsql security definer set search_path = public as $$
declare
  v_email text;
  v_display_name text;
  inv pelada_invites;
  target peladas;
begin
  select email into v_email from auth.users where id = auth.uid();
  select * into inv from pelada_invites where id = p_invite_id;
  if v_email is null or inv.id is null or lower(inv.email) <> lower(v_email) then
    raise exception 'Convite não encontrado';
  end if;

  select apelido into v_display_name from profiles where id = auth.uid();
  v_display_name := coalesce(nullif(v_display_name, ''), 'Novo jogador');
  insert into members (pelada_id, user_id, name)
  values (inv.pelada_id, auth.uid(), v_display_name)
  on conflict (pelada_id, user_id) where user_id is not null do nothing;
  delete from pelada_invites where id = inv.id;

  select * into target from peladas where id = inv.pelada_id;
  return target;
end;
$$;
revoke all on function accept_pelada_invite(uuid) from public;
grant execute on function accept_pelada_invite(uuid) to authenticated;

create or replace function decline_pelada_invite(p_invite_id uuid)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_email text;
  inv pelada_invites;
begin
  select email into v_email from auth.users where id = auth.uid();
  select * into inv from pelada_invites where id = p_invite_id;
  if v_email is null or inv.id is null or lower(inv.email) <> lower(v_email) then
    raise exception 'Convite não encontrado';
  end if;
  delete from pelada_invites where id = inv.id;
end;
$$;
revoke all on function decline_pelada_invite(uuid) from public;
grant execute on function decline_pelada_invite(uuid) to authenticated;

-- add_guest deixava o INSERT falhar na unique constraint crua
-- (members_pelada_id_name_key) e o erro do Postgres ("duplicate key value
-- violates unique constraint ...") ia direto pra tela do usuário. Checa nome
-- duplicado antes e levanta uma mensagem legível.
create or replace function add_guest(p_event_id uuid, p_name text)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_pelada_id uuid;
  v_caller_member uuid;
  v_blocked boolean;
  v_limit int;
  v_brought int;
  v_name text;
  v_new_member uuid;
begin
  v_name := trim(p_name);
  if v_name = '' then raise exception 'nome do convidado é obrigatório'; end if;

  select e.pelada_id into v_pelada_id from events e where e.id = p_event_id;
  if v_pelada_id is null then raise exception 'rodada não encontrada'; end if;

  select m.id, m.bloqueado into v_caller_member, v_blocked
    from members m where m.pelada_id = v_pelada_id and m.user_id = auth.uid();
  if v_caller_member is null then raise exception 'não é membro desta pelada'; end if;
  if v_blocked then raise exception 'sua participação nesta pelada está bloqueada'; end if;

  select convite_limit_por_membro into v_limit from peladas where id = v_pelada_id;
  if coalesce(v_limit, 0) <= 0 then
    raise exception 'convites não estão habilitados nesta pelada';
  end if;

  select count(*) into v_brought
    from event_participants ep
    join members m on m.id = ep.member_id
   where ep.event_id = p_event_id and m.convidado_por_member_id = v_caller_member;
  if v_brought >= v_limit then
    raise exception 'limite de % convidado(s) já atingido nesta rodada', v_limit;
  end if;

  if exists (select 1 from members where pelada_id = v_pelada_id and name = v_name) then
    raise exception 'Já existe um jogador chamado "%" nesta pelada. Tente um nome diferente (sobrenome, apelido).', v_name;
  end if;

  insert into members (id, pelada_id, name, tier, is_guest, convidado_por_member_id)
  values (gen_random_uuid(), v_pelada_id, v_name, 'diarista', true, v_caller_member)
  returning id into v_new_member;

  insert into event_participants (event_id, member_id, status, confirmou_em)
  values (p_event_id, v_new_member, 'confirmou', now());

  return v_new_member;
end;
$$;

revoke all on function add_guest(uuid, text) from public;
revoke execute on function add_guest(uuid, text) from anon;
grant execute on function add_guest(uuid, text) to authenticated;

-- Convidados (is_guest=true) não têm conta (user_id null), então a tag de
-- goleiro (posicao/posicao2 em `profiles`, account-level) nunca podia
-- alcançá-los -- diretoria não conseguia marcar um convidado como goleiro
-- pro sorteio balancear direito. Override por pelada, direto em `members`
-- (funciona pra qualquer member, mas só faz sentido de verdade pra
-- convidado -- membro com conta já usa o perfil normalmente).
alter table members add column if not exists goleiro_override boolean not null default false;

create or replace function set_member_goleiro_override(p_member_id uuid, p_goleiro boolean)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_pelada_id uuid;
begin
  select pelada_id into v_pelada_id from members where id = p_member_id;
  if v_pelada_id is null then raise exception 'jogador não encontrado'; end if;
  if not is_pelada_organizer(v_pelada_id) then raise exception 'sem permissão'; end if;

  update members set goleiro_override = p_goleiro where id = p_member_id;
end;
$$;

revoke all on function set_member_goleiro_override(uuid, boolean) from public;
revoke execute on function set_member_goleiro_override(uuid, boolean) from anon;
grant execute on function set_member_goleiro_override(uuid, boolean) to authenticated;

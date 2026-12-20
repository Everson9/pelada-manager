-- Substitui o goleiro_override (boolean, migration anterior) por uma
-- posição completa -- pedido do usuário: mesmo sendo cosmético pra tudo
-- que não é goleiro, convidado devia poder ter qualquer posição (zagueiro,
-- atacante etc), igual jogador com conta tem via profiles.posicao/posicao2.
alter table members drop column if exists goleiro_override;
alter table members add column if not exists posicao_override text
  check (posicao_override in ('goleiro','lateral','zagueiro','meia','atacante','gandula','outro'));

drop function if exists set_member_goleiro_override(uuid, boolean);

create or replace function set_member_posicao_override(p_member_id uuid, p_posicao text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_pelada_id uuid;
begin
  if p_posicao is not null and p_posicao not in ('goleiro','lateral','zagueiro','meia','atacante','gandula','outro') then
    raise exception 'posição inválida';
  end if;

  select pelada_id into v_pelada_id from members where id = p_member_id;
  if v_pelada_id is null then raise exception 'jogador não encontrado'; end if;
  if not is_pelada_organizer(v_pelada_id) then raise exception 'sem permissão'; end if;

  update members set posicao_override = p_posicao where id = p_member_id;
end;
$$;

revoke all on function set_member_posicao_override(uuid, text) from public;
revoke execute on function set_member_posicao_override(uuid, text) from anon;
grant execute on function set_member_posicao_override(uuid, text) to authenticated;

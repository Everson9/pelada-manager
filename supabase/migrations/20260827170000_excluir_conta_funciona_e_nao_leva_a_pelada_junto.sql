-- Excluir conta: destravar, sem transformar em destruição.
--
-- Achado em 2026-08-27, no review de compliance do Google (exclusão de conta é
-- requisito obrigatório da Play Store desde 2024, e tem que funcionar de
-- verdade).
--
-- **Estava quebrado.** `delete_my_account()` faz `delete from auth.users`, e
-- duas colunas de autoria apontam pra lá com `on delete no action`:
-- `member_skill_ratings.updated_by` e `stat_contestations.resolved_by`. Ou
-- seja: qualquer pessoa que já tenha dado nota de habilidade a um jogador — o
-- que é o normal pra qualquer dono — leva violação de chave estrangeira e vê
-- só "Não foi possível excluir a conta". Reproduzido na base real:
--
--   ERROR 23503: update or delete on table "users" violates foreign key
--   constraint "member_skill_ratings_updated_by_fkey"
--
-- Essas duas colunas registram QUEM fez, não são donas de nada. Todas as
-- irmãs delas no schema já usam `set null` (`baixa_por` em dois lugares,
-- `created_by` em `pelada_invites`). As duas ficaram de fora e ninguém notou,
-- porque ninguém tinha tentado apagar a conta.
--
-- **E o que estava atrás disso era pior.** `peladas.owner_id` é `on delete
-- cascade`: destravar o FK acima, sozinho, faria o botão sair de "quebrado"
-- para "apaga a pelada inteira" — membros, rodadas, histórico e estatísticas
-- de todo mundo, por causa de um toque de UMA pessoa, sem aviso.
--
-- Então o destravamento vem com guarda: quem é dono de uma pelada que tem
-- outra gente dentro é RECUSADO, com uma mensagem que diz o que fazer. Bloquear
-- com explicação é melhor que destruir em silêncio.
--
-- **O que fica pro dono decidir:** qual é o certo quando o dono sai — passar a
-- pelada pra alguém da diretoria, ou arquivar? Hoje não existe "transferir
-- pelada", então a guarda manda excluir a pelada primeiro, que é o único
-- caminho que já existe. Se virar spec, esta guarda é o lugar de mexer.

alter table member_skill_ratings
  drop constraint if exists member_skill_ratings_updated_by_fkey;
alter table member_skill_ratings
  add constraint member_skill_ratings_updated_by_fkey
  foreign key (updated_by) references auth.users(id) on delete set null;

alter table stat_contestations
  drop constraint if exists stat_contestations_resolved_by_fkey;
alter table stat_contestations
  add constraint stat_contestations_resolved_by_fkey
  foreign key (resolved_by) references auth.users(id) on delete set null;

create or replace function delete_my_account()
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_pelada text;
  v_quantos int;
begin
  if auth.uid() is null then
    raise exception 'Autenticação obrigatória';
  end if;

  -- Pelada com outra gente dentro não morre junto com o dono. Só conta quem
  -- NÃO é o próprio dono: uma pelada onde ele é o único cadastrado não é
  -- história de mais ninguém, e pode ir embora com ele.
  select p.name,
         (select count(*) from members m
           where m.pelada_id = p.id
             and m.user_id is not null
             and m.user_id <> auth.uid())
    into v_pelada, v_quantos
    from peladas p
   where p.owner_id = auth.uid()
   order by (select count(*) from members m2 where m2.pelada_id = p.id) desc
   limit 1;

  if v_quantos is not null and v_quantos > 0 then
    raise exception 'Você é dono da pelada "%" , que tem % pessoa(s) além de você. Exclua a pelada ou passe-a para outra pessoa antes de excluir a conta.', v_pelada, v_quantos;
  end if;

  delete from auth.users where id = auth.uid();
end;
$$;

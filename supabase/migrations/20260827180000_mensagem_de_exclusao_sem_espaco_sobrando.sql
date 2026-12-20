-- Tira o espaço sobrando antes da vírgula na recusa de excluir conta.
--
-- `'... pelada "%" , que tem ...'` saía como `pelada "Pelada Teste" , que tem`.
-- Detalhe bobo, e não seria migration própria se a de origem
-- (`20260827170000`) ainda não estivesse aplicada — regra da casa: migration
-- aplicada não se edita.
--
-- Vale a correção porque esta mensagem passou a ser MOSTRADA: o cliente
-- descartava o texto do servidor e dizia só "Não foi possível excluir a
-- conta", deixando a pessoa presa sem saber o que fazer. Agora ela aparece
-- inteira na tela, então a pontuação virou coisa que alguém lê.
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
    raise exception 'Você é dono da pelada "%", que tem % pessoa(s) além de você. Exclua a pelada ou passe-a para outra pessoa antes de excluir a conta.', v_pelada, v_quantos;
  end if;

  delete from auth.users where id = auth.uid();
end;
$$;

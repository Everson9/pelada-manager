-- O canal de aquisição "convite" deixa de ser aceito pelo servidor.
--
-- Por que no BANCO e não só no app: o cliente já foi corrigido
-- (`src/lib/aquisicao.ts`), mas correção de cliente só vale para quem atualizou. O
-- APK publicado no canal `preview` continua rodando o classificador antigo, que
-- marcava `convite` ao abrir `/invite` — a tela do próprio organizador. Enquanto
-- houver aparelho com bundle velho, o servidor é o único lugar que fecha a porta.
--
-- Por que o canal não existe: este app não emite link de convite. Convida-se por
-- e-mail (o aviso aparece dentro do app) ou por um código de 6 caracteres que a
-- pessoa digita. Sem URL de convite, não há chegada por convite para medir — e um
-- canal que ninguém pode produzir de propósito é um canal que qualquer um produz
-- por acidente.
--
-- Efeito nos dados de hoje: nenhum. Conferido antes de escrever isto —
-- `select count(*) from profiles where origem is not null` devolve zero. A etiqueta
-- nunca chegou a ser gravada para conta alguma, o que aliás confirma o diagnóstico.
--
-- Quando o link de convite existir, ele deve trazer um parâmetro PRÓPRIO
-- (`?convite=CODIGO`) e este `in (...)` volta a aceitar o valor. Nunca reaproveitar
-- `code`: esse parâmetro é do retorno do login com Google (PKCE).

create or replace function public.registrar_origem_da_conta(p_origem text, p_detalhe text default null)
returns void
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  v_origem text;
begin
  if auth.uid() is null then
    raise exception 'Autenticação obrigatória';
  end if;

  v_origem := lower(trim(coalesce(p_origem, '')));
  -- 'convite' saiu da lista: cliente antigo que ainda mande esse valor cai em
  -- 'direto', que é a verdade sobre uma chegada que ninguém consegue atribuir.
  if v_origem not in ('campanha', 'indicacao', 'direto') then
    v_origem := 'direto';
  end if;

  -- Só grava quem ainda não tem etiqueta. Sem o `is null` no where, cada
  -- abertura do app reescreveria a origem com o caminho daquela sessão.
  update profiles
     set origem = v_origem,
         -- O detalhe é cortado: ele vem da barra de endereço, e a barra de
         -- endereço aceita qualquer coisa.
         origem_detalhe = nullif(left(regexp_replace(coalesce(p_detalhe, ''), '[^a-zA-Z0-9._\-]', '', 'g'), 60), ''),
         origem_registrada_em = now()
   where id = auth.uid()
     and origem is null;
end;
$function$;

-- Se alguma etiqueta 'convite' tiver sido gravada entre esta migration e a leitura
-- acima, ela vira 'direto': o número que ela alimentava não significa nada.
update public.profiles set origem = 'direto' where origem = 'convite';

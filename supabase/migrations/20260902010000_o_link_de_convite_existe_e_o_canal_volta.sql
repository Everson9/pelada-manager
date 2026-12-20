-- O canal de aquisição "convite" volta a ser aceito, porque agora o link existe.
--
-- Em 01/09 este mesmo `in (...)` tirou `convite` da lista, e a razão estava certa:
-- o app não emitia link nenhum. Convidava-se por e-mail (aviso dentro do app) ou
-- por um código que a pessoa digitava — e um canal que ninguém consegue produzir
-- de propósito é um canal que qualquer um produz por acidente. Aquela migration
-- fechou a porta e deixou escrito o que a reabriria: "quando o link de convite
-- existir, ele deve trazer um parâmetro PRÓPRIO (`?convite=CODIGO`)".
--
-- É o que passou a existir: `src/lib/conviteLink.ts` monta o link, `app/invite.tsx`
-- o emite na aba Código, e `src/components/ConviteLinkGate.tsx` pede o aceite antes
-- de entrar na pelada. `code` continua fora e nunca entra: é o parâmetro do retorno
-- do login com Google (PKCE), e disputar esse nome com o fluxo de autenticação já
-- custou dois defeitos.
--
-- O que o `origem_detalhe` guarda neste caso é o próprio código do convite — que é
-- público por natureza (o organizador o cola num grupo de WhatsApp) e diz qual
-- pelada trouxe a conta, que é a única pergunta útil sobre este canal. O `left(...)`
-- e o `regexp_replace` de sempre continuam valendo: o valor vem da barra de
-- endereço, e a barra de endereço aceita qualquer coisa.
--
-- Aditiva e reversível na prática: a única mudança é o vocabulário aceito. Contas
-- já etiquetadas não são tocadas — a gravação continua sendo a primeira que vence.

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
  if v_origem not in ('convite', 'campanha', 'indicacao', 'direto') then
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

-- Deliberadamente NÃO há `update profiles set origem = 'convite' ...` aqui. As
-- contas que a migration de 01/09 converteu para 'direto' chegaram por um canal
-- que de fato não existia; reetiquetá-las seria inventar história.

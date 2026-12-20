-- De onde vem quem se cadastra.
--
-- Hoje não existe nenhuma fonte de aquisição instrumentada: a aba Marketing do
-- painel está literalmente com `marketing: null`, e a única resposta possível
-- sobre crescimento é "acho que vem do WhatsApp". Sem isto, qualquer decisão
-- de divulgação é opinião, e não há como saber se uma campanha funcionou.
--
-- O que se mede aqui é UMA coisa, a mais barata e a mais decisiva: por qual
-- porta a conta entrou. Não é analytics de comportamento, não há cookie, não
-- há identificador de terceiros — é uma etiqueta por conta, gravada uma vez.
--
-- **A primeira gravação vence.** Uma conta nasce por um caminho só; deixar o
-- valor ser reescrito depois transformaria "de onde veio" em "onde esteve por
-- último", que é outra pergunta e não a que se quer responder.
alter table profiles
  add column if not exists origem text,
  add column if not exists origem_detalhe text,
  add column if not exists origem_registrada_em timestamptz;

comment on column profiles.origem is
  'Por qual porta a conta entrou: convite, campanha, indicacao, direto. Primeira gravacao vence.';
comment on column profiles.origem_detalhe is
  'Qualificador livre da origem: o utm_source da campanha, o host de quem indicou. Nunca dado pessoal.';

create index if not exists profiles_origem_idx on profiles (origem) where origem is not null;

-- Vocabulário fechado de propósito. Origem em texto livre vira trinta grafias
-- da mesma coisa em três meses, e aí a contagem não soma.
create or replace function public.registrar_origem_da_conta(
  p_origem text,
  p_detalhe text default null
)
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

grant execute on function public.registrar_origem_da_conta(text, text) to authenticated;

-- Leitura para o /admin e para o conector do painel.
create or replace function public.admin_get_aquisicao()
returns table(origem text, detalhe text, contas bigint, contas_30d bigint)
language plpgsql
stable security definer
set search_path to 'public'
as $function$
begin
  if not is_platform_admin() then raise exception 'sem permissão'; end if;

  return query
    select coalesce(p.origem, 'sem etiqueta') as origem,
           coalesce(p.origem_detalhe, '—') as detalhe,
           count(*) as contas,
           count(*) filter (where p.created_at > now() - interval '30 days') as contas_30d
      from profiles p
     group by 1, 2
     order by 3 desc;
end;
$function$;

grant execute on function public.admin_get_aquisicao() to authenticated;

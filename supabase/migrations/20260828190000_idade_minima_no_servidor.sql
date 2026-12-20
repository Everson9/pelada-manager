-- A régua de idade dos termos passa a valer no servidor, não só na tela.
--
-- Os termos dizem, desde 21/08, que conta própria é de 16 anos para cima (e de
-- 16 a 18 com autorização de quem responde pela pessoa). Até 28/08 nada disso
-- existia em código: o campo `nascimento` era opcional no perfil, então bastava
-- não preencher. A validação de tela que subiu hoje só morde quem digita — e
-- validação de tela é pedido, não regra.
--
-- Aqui a regra fica onde ela se cumpre: no banco.

-- 1) Nenhum perfil pode gravar nascimento de menor de 16.
--
-- Trigger em vez de CHECK porque a conta depende de `current_date`, que não é
-- imutável e por isso não entra em constraint.
create or replace function profiles_valida_idade_minima()
returns trigger
language plpgsql
as $$
begin
  if new.nascimento is not null
     and new.nascimento > (current_date - interval '16 years') then
    raise exception 'Os Termos de Uso não permitem conta própria para menores de 16 anos. Um organizador adulto pode incluir a pessoa na pelada.'
      using errcode = 'check_violation';
  end if;
  return new;
end;
$$;

drop trigger if exists trg_profiles_valida_idade on profiles;
create trigger trg_profiles_valida_idade
  before insert or update of nascimento on profiles
  for each row execute function profiles_valida_idade_minima();

-- 2) A data informada no cadastro chega ao perfil.
--
-- O app passa `nascimento` no metadata do `signUp`. Sem isto, a resposta do
-- formulário morreria em `auth.users` e o perfil nasceria vazio — que é
-- exatamente o buraco que estamos fechando. Cadastro por Google não passa data
-- nenhuma; nesse caminho quem cobra é a tela obrigatória de completar perfil.
create or replace function handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_nascimento date;
begin
  begin
    v_nascimento := nullif(new.raw_user_meta_data ->> 'nascimento', '')::date;
  exception when others then
    -- Metadata é texto livre vindo do cliente: data torta não pode derrubar a
    -- criação da conta. Cai para nulo e a tela obrigatória cobra depois.
    v_nascimento := null;
  end;

  insert into public.profiles (id, nascimento) values (new.id, v_nascimento)
  on conflict (id) do nothing;
  return new;
end;
$$;

-- 3) Menor de 18 não assina.
--
-- Não é LGPD, é Código Civil: entre 16 e 18 a pessoa é relativamente incapaz, e
-- contrato assinado sem assistência do responsável é anulável — ou seja, a
-- assinatura poderia ser desfeita depois, com devolução. Barrar antes é mais
-- barato que discutir depois, e evita cobrar de quem não podia contratar.
create or replace function pode_assinar_por_idade(p_user_id uuid)
returns boolean
language sql
security definer
stable
set search_path = public
as $$
  -- Sem data informada, não bloqueia: a ausência do dado não é prova de nada, e
  -- travar a loja por um campo em branco fecharia a porta por onde entra
  -- dinheiro. A cobrança da data é da tela obrigatória de perfil.
  select coalesce(
    (select p.nascimento <= (current_date - interval '18 years')
       from profiles p where p.id = p_user_id),
    true
  );
$$;

revoke all on function pode_assinar_por_idade(uuid) from public;
revoke execute on function pode_assinar_por_idade(uuid) from anon;
grant execute on function pode_assinar_por_idade(uuid) to authenticated, service_role;

-- 4) O /admin passa a ver quantos menores existem.
--
-- Sem isto, "não sabíamos" é verdade para sempre: até hoje a única forma de
-- saber era rodar SQL à mão. Vai em `admin_get_adoption_stats`, que é a função
-- que a tela já consome, e não numa função nova que ninguém abriria.
--
-- `drop` antes do `create` porque mudar o tipo de retorno de uma função que já
-- existe não é permitido — três colunas novas mudam o tipo.
drop function if exists admin_get_adoption_stats();

create function admin_get_adoption_stats()
returns table (
  total_peladas bigint,
  total_members_with_account bigint,
  active_last_7d bigint,
  push_alcancaveis bigint,
  push_total_contas bigint,
  contas_menores_de_16 bigint,
  contas_de_16_a_18 bigint,
  contas_sem_nascimento bigint
)
language plpgsql
stable
security definer
set search_path = public, auth
as $$
begin
  if not is_platform_admin() then raise exception 'sem permissão'; end if;

  return query select
    (select count(*) from public.peladas),
    (select count(*) from public.members where user_id is not null),
    (select count(*) from auth.users where last_sign_in_at > now() - interval '7 days'),
    -- Alcançável = tem pelo menos um caminho de entrega, nativo ou web. Contar
    -- os dois separados enganaria: a mesma pessoa costuma ter os dois.
    (select count(*) from auth.users u
      where exists (select 1 from public.expo_push_tokens t where t.user_id = u.id)
         or exists (select 1 from public.push_subscriptions s where s.user_id = u.id)),
    (select count(*) from auth.users),
    (select count(*) from public.profiles where nascimento > (current_date - interval '16 years')),
    (select count(*) from public.profiles
      where nascimento > (current_date - interval '18 years')
        and nascimento <= (current_date - interval '16 years')),
    -- Conta sem data é o ponto cego que sobra: o cadastro passou a pedir, mas
    -- quem entrou antes (e quem entra pelo Google) pode não ter respondido.
    (select count(*) from public.profiles where nascimento is null);
end;
$$;

revoke all on function admin_get_adoption_stats() from public;
revoke execute on function admin_get_adoption_stats() from anon;
grant execute on function admin_get_adoption_stats() to authenticated;

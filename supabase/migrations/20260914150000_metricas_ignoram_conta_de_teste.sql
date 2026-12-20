-- As métricas de adoção passam a ignorar as contas `@peladateste.com`.
--
-- POR QUE AGORA: a Google Play exige credenciais de teste que abram o app
-- inteiro para o revisor, e essa conta precisa ser PERMANENTE — o Google
-- re-revisa a cada atualização, e conta que sumiu no meio vira recusa. Só que
-- ambiente de teste vivendo em produção já custou caro aqui: em 27/08 eram 28
-- das 66 contas, e o alcance de push aparecia como "1 em 66" quando o número
-- honesto era "1 em 38". O seed foi apagado em 28/08 justamente por isso.
--
-- Esta migration desarma o dilema: a conta de teste pode ficar, porque deixa de
-- mentir nos números que o dono olha.
--
-- O RECORTE, e ele é deliberado:
--
--   * `admin_get_adoption_stats` (esta função) responde "como está o produto?".
--     Aqui conta de teste é ruído pura e simplesmente, e sai — incluindo as
--     peladas que ela criou, senão o total de peladas continuaria inflado.
--
--   * `collect_platform_usage` NÃO muda, de propósito. O `auth_mau` de lá
--     responde "quanto do plano da Supabase já foi gasto?", e a Supabase conta
--     a conta de teste como qualquer outra na hora de cobrar. Descontá-la ali
--     produziria um número tranquilizador e falso justo na métrica que existe
--     para avisar que o plano vai estourar. Tamanho de banco e storage, pelo
--     mesmo motivo, seguem medindo tudo.
--
-- O domínio `@peladateste.com` não é registrado e nunca recebe e-mail: ele só
-- existe como marcador, e é o mesmo que `scripts/seed-teste.mjs` cria e apaga.
-- Se um dia o ambiente de teste mudar de domínio, é aqui que se mexe.
--
-- `drop` antes do `create` porque a assinatura não muda, mas manter o par
-- explícito evita a surpresa de um `create or replace` que herda o corpo velho
-- em parte. As permissões são recriadas no fim, como na migration de 28/08.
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

  return query
  with teste as (
    select id from auth.users where email like '%@peladateste.com'
  )
  select
    -- Pelada de conta de teste sai junto: contar a pelada e não a pessoa
    -- deixaria o total de peladas inflado, que é metade do estrago antigo.
    (select count(*) from public.peladas p
      where p.owner_id not in (select id from teste)),
    (select count(*) from public.members m
      where m.user_id is not null and m.user_id not in (select id from teste)),
    (select count(*) from auth.users u
      where u.last_sign_in_at > now() - interval '7 days'
        and u.id not in (select id from teste)),
    -- Alcançável = tem pelo menos um caminho de entrega, nativo ou web. Contar
    -- os dois separados enganaria: a mesma pessoa costuma ter os dois.
    (select count(*) from auth.users u
      where u.id not in (select id from teste)
        and (exists (select 1 from public.expo_push_tokens t where t.user_id = u.id)
          or exists (select 1 from public.push_subscriptions s where s.user_id = u.id))),
    (select count(*) from auth.users u where u.id not in (select id from teste)),
    (select count(*) from public.profiles pr
      where pr.nascimento > (current_date - interval '16 years')
        and pr.id not in (select id from teste)),
    (select count(*) from public.profiles pr
      where pr.nascimento > (current_date - interval '18 years')
        and pr.nascimento <= (current_date - interval '16 years')
        and pr.id not in (select id from teste)),
    -- Conta sem data é o ponto cego que sobra: o cadastro passou a pedir, mas
    -- quem entrou antes (e quem entra pelo Google) pode não ter respondido.
    (select count(*) from public.profiles pr
      where pr.nascimento is null and pr.id not in (select id from teste));
end;
$$;

revoke all on function admin_get_adoption_stats() from public;
revoke execute on function admin_get_adoption_stats() from anon;
grant execute on function admin_get_adoption_stats() to authenticated;

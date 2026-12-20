-- Conserta uma armadilha que eu mesmo plantei na migration de 40 minutos atrás
-- (`20260914150000_metricas_ignoram_conta_de_teste.sql`).
--
-- Lá eu escrevi `where p.owner_id not in (select id from teste)` para tirar as
-- peladas das contas de teste do total. **`peladas.owner_id` é anulável**
-- (conferido no `information_schema`: `is_nullable = YES`), e em SQL
-- `NULL not in (...)` não é verdadeiro nem falso: é NULL. O `where` descarta a
-- linha. Ou seja: uma pelada órfã, sem dono, sumiria de `total_peladas` **sem
-- erro, sem aviso e sem ninguém notar** — que é o pior tipo de defeito de
-- métrica, e um que este projeto já pagou antes.
--
-- Hoje existem 0 peladas sem dono, então o número que o painel mostra está
-- certo. Isto é conserto de armadilha, não de estrago: eu preferi não deixar
-- de pé uma consulta que só está correta enquanto uma coluna anulável estiver
-- sem nulos.
--
-- `not exists` é imune: ele compara linha a linha e uma comparação com NULL
-- simplesmente não casa, em vez de envenenar a expressão inteira. As demais
-- colunas da função usavam `not in` sobre chaves primárias (`auth.users.id`,
-- `profiles.id`), que nunca são nulas — mas passaram todas para `not exists`
-- assim mesmo, porque métrica com duas formas de escrever a mesma regra é
-- convite para a próxima pessoa copiar a errada.
--
-- Migration aditiva, como manda a casa: a de 15:00 fica onde está, aplicada, e
-- esta corrige por cima.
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
  select
    (select count(*) from public.peladas p
      where not exists (select 1 from auth.users t
                         where t.id = p.owner_id and t.email like '%@peladateste.com')),
    (select count(*) from public.members m
      where m.user_id is not null
        and not exists (select 1 from auth.users t
                         where t.id = m.user_id and t.email like '%@peladateste.com')),
    (select count(*) from auth.users u
      where u.last_sign_in_at > now() - interval '7 days'
        and u.email not like '%@peladateste.com'),
    -- Alcançável = tem pelo menos um caminho de entrega, nativo ou web. Contar
    -- os dois separados enganaria: a mesma pessoa costuma ter os dois.
    (select count(*) from auth.users u
      where u.email not like '%@peladateste.com'
        and (exists (select 1 from public.expo_push_tokens t where t.user_id = u.id)
          or exists (select 1 from public.push_subscriptions s where s.user_id = u.id))),
    (select count(*) from auth.users u where u.email not like '%@peladateste.com'),
    (select count(*) from public.profiles pr
      where pr.nascimento > (current_date - interval '16 years')
        and not exists (select 1 from auth.users t
                         where t.id = pr.id and t.email like '%@peladateste.com')),
    (select count(*) from public.profiles pr
      where pr.nascimento > (current_date - interval '18 years')
        and pr.nascimento <= (current_date - interval '16 years')
        and not exists (select 1 from auth.users t
                         where t.id = pr.id and t.email like '%@peladateste.com')),
    -- Conta sem data é o ponto cego que sobra: o cadastro passou a pedir, mas
    -- quem entrou antes (e quem entra pelo Google) pode não ter respondido.
    (select count(*) from public.profiles pr
      where pr.nascimento is null
        and not exists (select 1 from auth.users t
                         where t.id = pr.id and t.email like '%@peladateste.com'));
end;
$$;

revoke all on function admin_get_adoption_stats() from public;
revoke execute on function admin_get_adoption_stats() from anon;
grant execute on function admin_get_adoption_stats() to authenticated;

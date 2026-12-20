-- O /admin passa a mostrar quantas contas conseguem receber push.
--
-- Medido em 2026-08-27, auditando a entrega de notificação pelas respostas do
-- pg_net em vez de pela fila: **`{"sent":0}` em 124 chamadas** contra
-- `{"sent":3}` em 3. O motivo não é defeito de envio — é alcance:
--
--   66 contas · 1 com token nativo · 1 com push web · **1 alcançável**
--
-- E é a mesma pessoa nos dois canais.
--
-- A causa é conhecida e não é bug: o registro de push só acontece quando alguém
-- abre a tela de Notificações e aperta "Ativar notificações". O
-- `PushAutoRefresh` re-registra sozinho, mas **só para quem já concedeu
-- permissão antes** — ele nunca pergunta. Quem nunca visitou aquela tela nunca
-- foi perguntado.
--
-- Isso é decisão de produto (pedir permissão de cara incomoda; não pedir custa
-- alcance), e não é minha. O que É problema é o dono não ter onde ver o número:
-- toda a máquina de notificação — o leque, o teto de rajada, o aviso agregado
-- de chegada que eu implementei hoje — está servindo uma pessoa, e nada na
-- tela diz isso.
--
-- Aditivo: só acrescenta colunas ao fim do retorno. A tela atual ignora o que
-- não conhece, então nada quebra antes do deploy do cliente.
drop function if exists admin_get_adoption_stats();

create function admin_get_adoption_stats()
returns table (
  total_peladas bigint,
  total_members_with_account bigint,
  active_last_7d bigint,
  push_alcancaveis bigint,
  push_total_contas bigint
)
language plpgsql
security definer
stable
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
    (select count(*) from auth.users);
end;
$$;

revoke all on function admin_get_adoption_stats() from public;
revoke execute on function admin_get_adoption_stats() from anon;
grant execute on function admin_get_adoption_stats() to authenticated;

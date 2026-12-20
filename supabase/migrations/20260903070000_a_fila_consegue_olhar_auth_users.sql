-- A fila de cobrança sem dono não conseguia ler `auth.users`.
--
-- `assinaturas_pagas_orfas` é `security_invoker` de propósito: como
-- `definer` ela leria como dona e viraria porta lateral para as assinaturas de
-- todo mundo (o defeito de 30/08, "definer lendo view invoker", pelo avesso).
-- Só que invoker também vale para o `not exists (... auth.users ...)` que ela
-- faz — e NENHUM papel do PostgREST tem direito sobre `auth.users`, service_role
-- inclusive. O job caía com:
--
--   500 {"error":"permission denied for table users"}
--
-- Achado porque a resposta HTTP foi lida em `net._http_response`, e não pelo
-- "succeeded" do pg_cron — que teria dito sucesso para sempre.
--
-- Correção: o único pedaço que precisa de privilégio sai para uma função
-- `security definer` mínima, e a view continua invoker. A função responde uma
-- pergunta só, sobre um uuid que o chamador já tem em mãos, e não devolve
-- nenhum dado da conta.
create or replace function public.conta_ainda_existe(p_user_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public, auth
as $$
  select exists (select 1 from auth.users u where u.id = p_user_id);
$$;

-- Fila de manutenção, não superfície de produto: quem lê é o job (service_role)
-- e o dono pelo SQL. Sem isto, `authenticated` ganharia uma sonda de existência
-- de conta de graça.
revoke execute on function public.conta_ainda_existe(uuid) from public, anon, authenticated;
grant execute on function public.conta_ainda_existe(uuid) to service_role;

drop view if exists public.assinaturas_pagas_orfas;

create view public.assinaturas_pagas_orfas as
select
  s.id,
  s.scope,
  s.scope_id,
  s.provider,
  s.status,
  s.stripe_subscription_id,
  s.asaas_subscription_id,
  s.current_period_end,
  s.created_at
from public.subscriptions s
where s.is_comp is not true
  and s.status <> 'canceled'
  and (
    (s.scope = 'pelada' and not exists (select 1 from public.peladas p where p.id = s.scope_id))
    or (s.scope = 'member' and not public.conta_ainda_existe(s.scope_id))
  );

alter view public.assinaturas_pagas_orfas set (security_invoker = true);

revoke all on public.assinaturas_pagas_orfas from anon, authenticated;
grant select on public.assinaturas_pagas_orfas to service_role;

notify pgrst, 'reload schema';

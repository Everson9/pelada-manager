-- O relógio do servidor, legível pelo cliente.
--
-- Comparar um `updated_at` vindo do Postgres com o `Date.now()` da máquina que
-- lê embute o desvio entre os dois relógios. Numa janela de tolerância de 12
-- segundos, um PC alguns minutos adiantado faz TODA escrita parecer velha — e o
-- UAT concluiria "a ação não chegou" para sempre, sem nada de errado no app.
--
-- PostgREST não expõe `now()` sem uma função, então aqui está ela: sem
-- argumento, sem dado de ninguém, só a hora de quem guarda os carimbos.
create or replace function public.agora()
returns timestamptz
language sql
stable
as $$
  select now();
$$;

grant execute on function public.agora() to anon, authenticated, service_role;

notify pgrst, 'reload schema';

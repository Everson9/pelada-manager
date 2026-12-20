-- A assinatura morre com o que ela habilita.
--
-- `subscriptions.scope_id` é polimórfico: aponta para `peladas.id` quando
-- `scope='pelada'` e para `auth.users.id` quando `scope='member'` (definido em
-- 20260808110000_subscriptions_two_scopes.sql). Uma coluna só não pode ter duas
-- chaves estrangeiras, então nunca houve `on delete cascade` — e apagar a
-- pelada deixava a linha viva para sempre.
--
-- Isso não é só sujeira: `subscriptions` é onde se lê quantas assinaturas
-- existem. Em 28/08 eram 26 linhas mortas contadas como assinatura, e em 03/09
-- o próprio seed de teste produziu mais duas em uma tarde — o número que
-- deveria dizer "quanto este produto vende" dizia outra coisa.
--
-- **Trigger e não faxina por cron** (a decisão que a pendência pedia): o cron
-- deixa uma janela em que a pelada já não existe e a assinatura ainda conta.
-- Como é justamente esse número que se olha para decidir, uma contagem certa
-- "quase sempre" não serve. O gatilho fecha na mesma transação do delete.

-- Pelada apagada: cai a assinatura DELA.
create or replace function public.apagar_assinatura_da_pelada()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  delete from public.subscriptions
  where scope = 'pelada' and scope_id = old.id;
  return old;
end;
$$;

drop trigger if exists trg_apagar_assinatura_da_pelada on public.peladas;
create trigger trg_apagar_assinatura_da_pelada
  after delete on public.peladas
  for each row execute function public.apagar_assinatura_da_pelada();

-- Conta apagada: cai o Jogador Pro DELA. Vive em `auth`, e por isso a função é
-- `security definer` — o dono do trigger é quem tem direito de escrever em
-- `public.subscriptions` a partir de um delete no schema de autenticação.
create or replace function public.apagar_assinatura_do_usuario()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  delete from public.subscriptions
  where scope = 'member' and scope_id = old.id;
  return old;
end;
$$;

drop trigger if exists trg_apagar_assinatura_do_usuario on auth.users;
create trigger trg_apagar_assinatura_do_usuario
  after delete on auth.users
  for each row execute function public.apagar_assinatura_do_usuario();

-- Faxina única do que já ficou para trás. A partir daqui os gatilhos acima
-- impedem que apareça de novo; esta parte é só o passado.
delete from public.subscriptions s
where (s.scope = 'pelada' and not exists (select 1 from public.peladas p where p.id = s.scope_id))
   or (s.scope = 'member' and not exists (select 1 from auth.users u where u.id = s.scope_id));

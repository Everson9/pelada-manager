-- Os 7 dias grátis passam a ser UMA VEZ POR CONTA, por função.
--
-- Como era: `alreadyHadTrial = existing != null`, e `existing` é a linha de
-- `subscriptions` daquele `scope_id`. Para `scope='member'` isso já era por
-- conta, porque o `scope_id` É o usuário. Para `scope='pelada'` o `scope_id` é
-- a PELADA — então bastava criar uma pelada nova para ganhar outros 7 dias, de
-- graça, quantas vezes quisesse. Uma conta podia usar o produto inteiro sem
-- nunca pagar: uma pelada nova por semana.
--
-- Isso não aparece em erro nenhum e não quebra nada — só drena receita em
-- silêncio, e quanto mais o produto crescer, mais caro fica. Decisão do dono
-- em 2026-08-28: um trial de Pelada Pro e um de Jogador Pro por conta, para
-- sempre. Quem já usou cria pelada nova à vontade — só que assinando.

create table if not exists public.pro_trials (
  user_id uuid not null references auth.users (id) on delete cascade,
  escopo text not null check (escopo in ('pelada', 'member')),
  primeiro_em timestamptz not null default now(),
  -- Guarda de qual pelada/assinatura veio, só para auditoria: se alguém
  -- reclamar que "nunca usei o teste grátis", a resposta tem data e origem.
  origem_scope_id uuid,
  primary key (user_id, escopo)
);

alter table public.pro_trials enable row level security;

-- A pessoa pode ver o próprio histórico — é o que deixa o paywall dizer a
-- verdade antes de ela clicar, em vez de prometer 7 dias e o servidor recusar
-- depois. Escrever é só do servidor: quem grava é o webhook, com service_role.
drop policy if exists "ve o proprio trial" on public.pro_trials;
create policy "ve o proprio trial" on public.pro_trials
  for select to authenticated
  using (user_id = auth.uid());

revoke insert, update, delete on table public.pro_trials from anon, authenticated;
grant select on table public.pro_trials to authenticated;
grant select, insert, update on table public.pro_trials to service_role;

-- ---------------------------------------------------------------------------
-- Backfill: quem JÁ assinou alguma vez já gastou o trial daquela função.
--
-- Sem isto, a mudança daria um trial novo de presente a todo mundo que já é
-- (ou foi) assinante — o oposto do que ela existe pra fazer. `is_comp` entra
-- junto de propósito: cortesia é acesso concedido, e quem já teve o produto de
-- graça não precisa de mais uma semana grátis para decidir.
insert into public.pro_trials (user_id, escopo, primeiro_em, origem_scope_id)
select s.scope_id, 'member', coalesce(s.created_at, now()), s.scope_id
  from public.subscriptions s
 where s.scope = 'member'
   and exists (select 1 from auth.users u where u.id = s.scope_id)
on conflict (user_id, escopo) do nothing;

insert into public.pro_trials (user_id, escopo, primeiro_em, origem_scope_id)
select p.owner_id, 'pelada', coalesce(s.created_at, now()), s.scope_id
  from public.subscriptions s
  join public.peladas p on p.id = s.scope_id
 where s.scope = 'pelada'
on conflict (user_id, escopo) do nothing;

-- ---------------------------------------------------------------------------
-- Quem é o dono do escopo. O checkout e o webhook precisam da MESMA resposta,
-- e ela não é óbvia: em `member` o scope_id é a conta, em `pelada` é a pelada
-- e o dono é o `owner_id`. Escrito uma vez aqui para os dois lados não
-- divergirem — divergência aqui vira trial dado a mais ou negado a quem tem
-- direito, e os dois são caros.
create or replace function public.dono_do_escopo(p_escopo text, p_scope_id uuid)
returns uuid
language sql
stable
security definer
set search_path = public
as $$
  select case
    when p_escopo = 'member' then p_scope_id
    when p_escopo = 'pelada' then (select owner_id from peladas where id = p_scope_id)
    else null
  end;
$$;

revoke all on function public.dono_do_escopo(text, uuid) from public, anon, authenticated;
grant execute on function public.dono_do_escopo(text, uuid) to service_role;

notify pgrst, 'reload schema';

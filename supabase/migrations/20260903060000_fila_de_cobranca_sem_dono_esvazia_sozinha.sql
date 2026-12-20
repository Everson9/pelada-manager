-- A fila de cobrança sem dono passa a esvaziar sozinha.
--
-- Duas coisas, e a primeira é uma correção da própria view:
--
-- 1) `assinaturas_pagas_orfas` (20260903030000) listava também as JÁ
--    CANCELADAS. Como lista de "o que preciso olhar" isso é ruído — a linha
--    cancelada é histórico, não trabalho —, e como FILA de um job é pior: ela
--    nunca esvaziaria, e "a fila está vazia" é justamente o sinal de que o job
--    trabalhou. Passa a mostrar só o que ainda cobra.
--
--    O critério de "ainda cobra" é o mesmo do `asaas-checkout` e da tranca de
--    20260903050000: tudo que não é `canceled`. `past_due` e `incomplete`
--    continuam com cobrança em curso no provedor mesmo sem dar Pro.
--
-- 2) Agenda `asaas-cancel-orphans`, que lê essa fila e encerra na Asaas.
--    Ele existe porque `asaas-cancel-subscription` precisa da sessão de quem
--    cancela, e ela não existe quando a CONTA foi apagada — e apagar a conta é
--    direito de eliminação (LGPD, Art. 18, VI), então não dá para trancar esse
--    caminho como se tranca o da pelada.
-- `drop` e não `create or replace`: o replace só aceita ACRESCENTAR coluna no
-- fim, e aqui entra `asaas_subscription_id` no meio — sem ela o job não tem o
-- id para cancelar na Asaas. Derrubar é seguro: a view nasceu hoje
-- (20260903030000) e nada depende dela ainda.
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
    or (s.scope = 'member' and not exists (select 1 from auth.users u where u.id = s.scope_id))
  );

alter view public.assinaturas_pagas_orfas set (security_invoker = true);

-- De hora em hora. Não precisa ser mais rápido: ninguém apaga conta em rajada,
-- e cada rodada é uma chamada à Asaas por linha. Precisa ser AUTOMÁTICO, que é
-- o ponto — dinheiro saindo sem dono não pode depender de alguém lembrar.
select cron.unschedule('asaas-cancel-orphans')
  where exists (select 1 from cron.job where jobname = 'asaas-cancel-orphans');

select cron.schedule(
  'asaas-cancel-orphans',
  '40 * * * *',
  $job$
    select net.http_post(
      url := 'https://SEU-PROJETO.supabase.co/functions/v1/asaas-cancel-orphans',
      headers := jsonb_build_object(
        'Content-Type', 'application/json',
        'x-asaas-cancel-orphans-cron',
        (select decrypted_secret from vault.decrypted_secrets where name = 'platform_monitoring_cron_secret')
      ),
      body := '{}'::jsonb
    );
  $job$
);

notify pgrst, 'reload schema';

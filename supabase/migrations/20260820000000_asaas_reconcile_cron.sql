-- Roda a cada 15 min: pega checkout pago sem assinatura correspondente
-- ainda (webhook falhou por qualquer motivo) e resolve sozinho. Rede de
-- segurança pra não depender de reenvio manual se acontecer em escala.
select cron.unschedule(jobid) from cron.job where jobname = 'asaas-reconcile-checkouts';

select cron.schedule(
  'asaas-reconcile-checkouts',
  '*/15 * * * *',
  $job$
    select net.http_post(
      url := 'https://SEU-PROJETO.supabase.co/functions/v1/asaas-reconcile-checkouts',
      headers := jsonb_build_object(
        'Content-Type', 'application/json',
        'x-asaas-reconcile-cron',
        (select decrypted_secret from vault.decrypted_secrets where name = 'platform_monitoring_cron_secret')
      ),
      body := '{}'::jsonb
    );
  $job$
);

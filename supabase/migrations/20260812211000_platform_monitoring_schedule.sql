-- Provision `platform_monitoring_cron_secret` in Supabase Vault before this
-- migration. Its matching Edge Function secret lives outside the repository.
select cron.unschedule(jobid) from cron.job where jobname = 'platform-monitoring-hourly';

select cron.schedule(
  'platform-monitoring-hourly',
  '7 * * * *',
  $job$
    select net.http_post(
      url := 'https://SEU-PROJETO.supabase.co/functions/v1/refresh-platform-monitoring',
      headers := jsonb_build_object(
        'Content-Type', 'application/json',
        'x-platform-monitoring-cron',
        (select decrypted_secret from vault.decrypted_secrets where name = 'platform_monitoring_cron_secret')
      ),
      body := '{}'::jsonb
    );
  $job$
);

-- Keep the Supabase capacity history current even when the owner does not
-- open /admin. Brevo remains refreshed on dashboard access because its API
-- secret is intentionally held only by the Edge Function.

select cron.unschedule(jobid)
from cron.job
where jobname = 'platform-usage-snapshot';

select cron.schedule(
  'platform-usage-snapshot',
  '10 3 * * *',
  $job$select public.collect_platform_usage();$job$
);

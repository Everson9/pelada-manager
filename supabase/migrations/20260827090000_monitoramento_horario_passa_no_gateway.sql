-- O monitoramento horário nunca chegou a rodar — 401 no gateway, toda hora.
--
-- Achado em 2026-08-27, procurando o histórico de CPU/RAM pra decidir a
-- pendência de custo de realtime. Não havia histórico: a última leitura de
-- `database_cpu_percent` era de 24/08 06:09, e tinha vindo do dono abrindo o
-- /admin, não do cron.
--
-- `cron.job_run_details` dizia `succeeded` nas últimas 24 execuções. Isso é
-- verdade e não quer dizer nada: o que "sucedeu" foi o `net.http_post`
-- ENFILEIRAR o pedido. A resposta de verdade mora em `net._http_response`, e
-- era sempre a mesma:
--
--   {"code":"UNAUTHORIZED_NO_AUTH_HEADER","message":"Missing authorization
--    header"}  401
--
-- O cron manda só o header `x-platform-monitoring-cron`, e
-- `refresh-platform-monitoring` NÃO está declarada com `verify_jwt = false` no
-- config.toml. Então o gateway recusa antes de a function existir — e a
-- function sabe aceitar o cron (`cronAuthorized`, index.ts:154), só nunca foi
-- consultada.
--
-- Conserto: mandar também o `Authorization` com a service-role key do vault,
-- que é exatamente o que `notif_fire_push` já faz pra falar com `send-push`.
--
-- Por que não declarar `verify_jwt = false` em vez disso: isso abriria a
-- function pra internet inteira, com a segurança dependendo só do header
-- secreto. Aqui não é preciso — é uma chamada de dentro do banco pra fora, e o
-- banco tem a chave. O header secreto continua sendo checado pela function,
-- então a autorização vira dupla em vez de virar única.
--
-- A lição, que é a de sempre neste projeto: **"succeeded" do agendador não é
-- "funcionou"**. Um envio assíncrono só está provado quando alguém olha a
-- resposta — senão a falha fica invisível pelo tempo que ninguém for procurar.

select cron.unschedule('platform-monitoring-hourly')
  where exists (select 1 from cron.job where jobname = 'platform-monitoring-hourly');

select cron.schedule(
  'platform-monitoring-hourly',
  '7 * * * *',
  $cron$
    select net.http_post(
      url := 'https://SEU-PROJETO.supabase.co/functions/v1/refresh-platform-monitoring',
      headers := jsonb_build_object(
        'Content-Type', 'application/json',
        'Authorization', 'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'service_role_key'),
        'x-platform-monitoring-cron',
        (select decrypted_secret from vault.decrypted_secrets where name = 'platform_monitoring_cron_secret')
      ),
      body := '{}'::jsonb
    );
  $cron$
);

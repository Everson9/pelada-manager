-- A assinatura do Play deixa de morrer sozinha na primeira renovação.
--
-- `google-play-verify-purchase` grava `current_period_end` com o `expiryTime`
-- do período comprado (~30 dias) e nunca mais toca na linha. Como
-- `is_pelada_pro`/`is_member_pro` exigem `current_period_end > now()`, no mês
-- 2 o Google cobrava, o cliente pagava e o app tirava o Pro. No sentido
-- inverso, cancelamento e reembolso feitos na Play também nunca chegavam aqui.
--
-- O jeito ideal é RTDN (Pub/Sub). Isto é o caminho sem infraestrutura nova:
-- uma varredura diária que reconsulta cada assinatura viva na Play Developer
-- API e regrava status e validade. Custa minutos de atraso, não dias.
--
-- A function sai calada enquanto os secrets do Google Play não existirem — não
-- adianta alarme diário por algo que depende da conta do Play Console.
select cron.unschedule('google-play-refresh-subscriptions')
  where exists (select 1 from cron.job where jobname = 'google-play-refresh-subscriptions');

select cron.schedule(
  'google-play-refresh-subscriptions',
  '20 8 * * *',
  $job$
    select net.http_post(
      url := 'https://SEU-PROJETO.supabase.co/functions/v1/google-play-refresh-subscriptions',
      headers := jsonb_build_object(
        'Content-Type', 'application/json',
        'x-google-play-refresh-cron',
        (select decrypted_secret from vault.decrypted_secrets where name = 'platform_monitoring_cron_secret')
      ),
      body := '{}'::jsonb
    );
  $job$
);

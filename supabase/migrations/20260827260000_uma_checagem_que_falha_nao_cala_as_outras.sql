-- Uma checagem que falha não pode calar as outras.
--
-- Achado lendo o comando do cron, depois de passar o dia corrigindo funções que
-- estouravam. O `notification-checks` roda quatro coisas no MESMO comando:
--
--   select check_encerramento_warning();
--   select check_payment_reminders();
--   select check_mercado_results();
--   select check_birthdays();
--
-- São statements separados dentro de um comando só, então a primeira exceção
-- aborta a transação e as seguintes **não rodam**. `check_encerramento_warning`
-- é a primeira da fila — e era exatamente ela que estourava com data torta,
-- até `20260827240000`.
--
-- O estrago desse acoplamento é maior que o de qualquer um dos bugs que eu
-- corrigi hoje: uma rodada com data escrita em prosa, numa pelada qualquer,
-- silenciava os lembretes de pagamento, o fechamento da votação do Tribunal e
-- os avisos de aniversário **da plataforma inteira**. E o pg_cron marcaria
-- `failed`, que é o campo que já provei hoje que ninguém lê.
--
-- Corrigir os estouros um a um não resolve isso: resolve os que eu conheço. O
-- que precisa mudar é a forma — cada checagem responde por si.
--
-- Mesmo tratamento pro `auto-open-close-checks`, que tem o mesmo formato com
-- duas funções.

create or replace function run_notification_checks()
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_nome text;
begin
  foreach v_nome in array array[
    'check_encerramento_warning',
    'check_payment_reminders',
    'check_mercado_results',
    'check_birthdays'
  ] loop
    begin
      execute format('select %I()', v_nome);
    exception when others then
      -- Falha de uma não interrompe a fila, e não some: vira linha em
      -- `app_errors`, que o /admin agrupa e conta. Sem isto, trocar a queda
      -- barulhenta por uma queda silenciosa seria piorar.
      begin
        insert into app_errors (source, message, platform, context)
        values (
          'cron_checagem_falhou',
          'A checagem periódica "' || v_nome || '" falhou: ' || sqlerrm,
          'database',
          jsonb_build_object('checagem', v_nome, 'sqlstate', sqlstate)
        );
      exception when others then
        raise warning 'run_notification_checks: nao consegui registrar falha de %: %', v_nome, sqlerrm;
      end;
    end;
  end loop;
end;
$$;

create or replace function run_open_close_checks()
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_nome text;
begin
  foreach v_nome in array array['auto_open_peladas', 'auto_close_peladas'] loop
    begin
      execute format('select %I()', v_nome);
    exception when others then
      begin
        insert into app_errors (source, message, platform, context)
        values (
          'cron_checagem_falhou',
          'A automação "' || v_nome || '" falhou: ' || sqlerrm,
          'database',
          jsonb_build_object('checagem', v_nome, 'sqlstate', sqlstate)
        );
      exception when others then
        raise warning 'run_open_close_checks: nao consegui registrar falha de %: %', v_nome, sqlerrm;
      end;
    end;
  end loop;
end;
$$;

revoke all on function run_notification_checks() from public;
revoke all on function run_open_close_checks() from public;
revoke execute on function run_notification_checks() from anon, authenticated;
revoke execute on function run_open_close_checks() from anon, authenticated;

-- ---------------------------------------------------------------------------
-- Os crons passam a chamar um wrapper só. Mesma cadência, mesmo efeito quando
-- tudo funciona.
select cron.unschedule('notification-checks')
  where exists (select 1 from cron.job where jobname = 'notification-checks');

select cron.schedule(
  'notification-checks',
  '*/10 * * * *',
  $cron$select run_notification_checks();$cron$
);

select cron.unschedule('auto-open-close-checks')
  where exists (select 1 from cron.job where jobname = 'auto-open-close-checks');

select cron.schedule(
  'auto-open-close-checks',
  '* * * * *',
  $cron$select run_open_close_checks();$cron$
);

-- Assinatura órfã que ninguém consegue cancelar precisa gritar no painel.
--
-- `20260903060000` declarou que "fila vazia é o sinal de que o job trabalhou".
-- Só que `asaas-cancel-orphans` cancela apenas `provider='asaas'`: uma órfã de
-- `google_play` ou `stripe` incrementa um contador, imprime `console.error` na
-- function e FICA na fila para sempre — o sinal escolhido como prova nunca
-- volta a valer, e o aviso morre num log que ninguém abre. Enquanto isso, do
-- outro lado, alguém segue sendo cobrado por uma pelada que não existe mais.
--
-- O alarme entra onde o dono de fato olha: `app_errors`, mesmo caminho do
-- `check_backup_atrasado`. Mensagem FIXA (o agrupamento de 20260827140000 conta
-- ocorrências pela mensagem — número dentro dela criaria um grupo novo a cada
-- execução e enterraria o painel); os detalhes vão no `context`.
--
-- 24 horas de carência de propósito: a órfã nasce no instante em que a pelada
-- é apagada, e o job roda de hora em hora. Avisar antes disso seria avisar de
-- algo que a própria rotina ia resolver sozinha no minuto seguinte.

create or replace function public.check_orfas_sem_cancelamento()
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  c_mensagem constant text := 'Assinatura órfã sem caminho de cancelamento automático. Cancele na mão no provedor.';
  v_quantas int;
  v_contexto jsonb;
begin
  select count(*),
         jsonb_build_object(
           'quantas', count(*),
           'providers', coalesce(jsonb_agg(distinct coalesce(o.provider, 'sem provider')), '[]'::jsonb),
           'escopos', coalesce(jsonb_agg(o.scope || ':' || o.scope_id), '[]'::jsonb),
           'onde_conferir', 'select * from assinaturas_pagas_orfas'
         )
    into v_quantas, v_contexto
  from public.assinaturas_pagas_orfas o
  where coalesce(o.provider, '') <> 'asaas'
    and o.created_at < now() - interval '24 hours';

  if v_quantas = 0 then
    return;
  end if;

  insert into public.app_errors (source, message, platform, context)
  values ('orfa_sem_cancelamento', c_mensagem, 'database', v_contexto);

  -- Só o grupo ABERTO, mesma correção que o alarme de backup levou hoje: sem
  -- isto, um incidente já resolvido passaria a exibir os dados de agora.
  update public.app_errors
     set context = v_contexto
   where source = 'orfa_sem_cancelamento'
     and message = c_mensagem
     and resolved_at is null;
end;
$$;

revoke all on function public.check_orfas_sem_cancelamento() from public;
revoke execute on function public.check_orfas_sem_cancelamento() from anon, authenticated;

select cron.unschedule('check-orfas-sem-cancelamento')
  where exists (select 1 from cron.job where jobname = 'check-orfas-sem-cancelamento');

-- Uma vez por dia basta: é trabalho manual do dono no provedor, não corrida.
select cron.schedule(
  'check-orfas-sem-cancelamento',
  '40 9 * * *',
  $cron$select check_orfas_sem_cancelamento();$cron$
);

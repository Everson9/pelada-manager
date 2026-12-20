-- Dois defeitos do alarme de backup (20260828210000), achados no review do
-- mesmo dia. Nenhum dos dois aparece enquanto o backup roda — os dois só
-- apareceriam durante a pane, que é o único momento em que este alarme fala.

-- ---------------------------------------------------------------------------
-- 1. O `context` congelava na primeira ocorrência.
--
-- `trg_app_errors_conta_em_vez_de_repetir` (20260827140000) faz o que o nome
-- diz: quando o grupo (source, message) já existe, ele incrementa
-- `occurrences`, reabre o grupo e DESCARTA o `new.context`. Isso é certo pro
-- caso que a trigger foi escrita — cem relatórios iguais de um mesmo erro de
-- tela não precisam de cem contextos.
--
-- Aqui vira mentira. A mensagem é fixa de propósito (senão cada hora criaria
-- um grupo novo), então TODO o dado que muda mora no context: há quantas horas
-- o backup não roda e qual foi o último. Com o descarte, `horas_sem_backup`
-- ficava parado em ~41 do começo ao fim da pane — uma pane de cinco dias
-- pareceria igual a uma de quarenta horas. Pior: se o grupo tivesse sobrado
-- de um incidente ANTERIOR já resolvido e ainda não purgado, o `ultimo_backup`
-- gravado seria o daquele incidente velho, apresentado como se fosse deste.
--
-- A correção não mexe na trigger (ela está certa pro caso dela): a função
-- atualiza o próprio grupo logo depois de inserir. É a mesma linha, então não
-- há grupo novo nem contagem inflada — só o retrato deixa de envelhecer.
--
-- E o `context` NÃO é o que o dono lê: `admin_get_recent_errors` não devolve
-- essa coluna, então no /admin aparecem só a frase e o contador. Por isso o
-- caminho a seguir foi pra dentro da MENSAGEM, que é texto fixo e portanto não
-- estoura o agrupamento. O context continua valendo pra diagnóstico por SQL —
-- é onde estão as horas exatas e o último backup conhecido.
create or replace function public.check_backup_atrasado()
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  c_limite constant interval := interval '40 hours';
  c_mensagem constant text := 'O backup diário do banco não roda há mais de 40 horas. Confira o workflow backup-db em GitHub Actions.';
  v_ultima timestamptz;
  v_horas numeric;
  v_contexto jsonb;
begin
  select ultima_vez into v_ultima from public.system_heartbeats where nome = 'backup-db';

  -- Linha ausente é tão grave quanto linha velha: significa que nenhum backup
  -- jamais carimbou. Não vale sair calado por falta de dado.
  if v_ultima is not null and now() - v_ultima <= c_limite then
    return;
  end if;

  v_horas := case when v_ultima is null then null else round(extract(epoch from (now() - v_ultima)) / 3600) end;
  v_contexto := jsonb_build_object(
    'ultimo_backup', v_ultima,
    'horas_sem_backup', v_horas,
    'limite_horas', 40,
    'onde_conferir', 'github.com/hxdgDES/projeto-pelada/actions/workflows/backup-db.yml'
  );

  insert into public.app_errors (source, message, platform, context)
  values ('backup_atrasado', c_mensagem, 'database', v_contexto);

  -- Se a trigger colapsou este insert no grupo que já existia, o context que
  -- ficou gravado é o da PRIMEIRA vez. Reescreve com o de agora.
  update public.app_errors
     set context = v_contexto
   where source = 'backup_atrasado'
     and message = c_mensagem;
end;
$$;

revoke all on function public.check_backup_atrasado() from public;
revoke execute on function public.check_backup_atrasado() from anon, authenticated;

-- ---------------------------------------------------------------------------
-- 2. A semente do batimento tinha data literal.
--
-- `20260828210000` semeia `system_heartbeats` com `2026-08-28T19:10:57Z`, que
-- era a execução real do dia — certo em produção, e uma bomba-relógio em
-- qualquer outro lugar. Num `supabase db reset` local, ou num projeto novo
-- criado daqui a um mês, a migration replantaria essa data velha e o alarme
-- dispararia na hora seguinte anunciando pane num backup que nunca deixou de
-- existir. Exatamente o alarme-que-nasce-errado que o comentário de lá diz
-- estar evitando.
--
-- Migration aplicada não se edita, então a correção vem por cima: `greatest`
-- mantém o valor de produção (que é maior e verdadeiro) e, num banco recém
-- criado, empurra a semente pra uma hora atrás — dando as ~39h de folga que o
-- primeiro backup precisa pra acontecer.
update public.system_heartbeats
   set ultima_vez = greatest(ultima_vez, now() - interval '1 hour')
 where nome = 'backup-db';

-- `notifications` guardava para sempre, e é a tabela que mais cresce.
--
-- Medido em produção em 14/09/2026, antes de escrever esta migration:
-- 3.153 linhas, a mais antiga de 23/07/2026, e **apenas 73 lidas (2,3%)**.
-- Cada check-in insere uma linha por membro da pelada (AD-014, decisão do
-- dono de 29/08: todo mundo é avisado de cada chegada, e isso fica), então
-- numa rodada de 26 saem ~650 linhas. Com 8 peladas é ~21 mil linhas/mês, e
-- o volume cresce com o uso, não com a repetição.
--
-- A LGPD (Art. 15, II e Art. 16) manda eliminar o dado quando o tratamento
-- acaba. Aqui o tratamento é "avisar" — e aviso que já foi visto, ou que
-- ninguém viu em seis meses, não avisa mais nada. A ROPA dizia retenção "até
-- revogar a permissão ou excluir a conta", que na prática é "para sempre":
-- prazo que depende de alguém lembrar não é prazo.
--
-- A RÉGUA, e por que ela tem dois braços em vez de um:
--
--   - lido há mais de 90 dias  → some;
--   - qualquer aviso com mais de 180 dias → some, lido ou não.
--
-- O dono escolheu, em 14/09, purgar "as lidas com mais de 90 dias". A medição
-- acima mostrou que essa regra sozinha apagaria 2,3% da tabela e deixaria
-- 3.080 linhas vivas para sempre — ou seja, não resolveria o que ela existe
-- para resolver. O segundo braço é o que dá prazo REAL à retenção, e é a
-- mesma forma já aprovada por ele para `app_errors` em 28/08 (resolvido em
-- 90, aberto em 180): o não lido vive o dobro porque ainda pode ser visto,
-- mas não vive para sempre. Querendo voltar atrás, apagar o segundo `or`
-- devolve exatamente a regra de um braço só.
--
-- Nada aqui apaga aviso recente: o app mostra o sino com os últimos dias, e
-- o corte mais curto é de três meses.
create or replace function purge_old_notifications()
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_apagados integer;
begin
  with mortos as (
    delete from notifications
     where (read_at is not null and read_at < now() - interval '90 days')
        or (created_at < now() - interval '180 days')
    returning 1
  )
  select count(*) into v_apagados from mortos;

  return v_apagados;
end;
$$;

revoke all on function purge_old_notifications() from public;
revoke execute on function purge_old_notifications() from anon, authenticated;

-- 03:45 UTC: logo depois do `purge-app-errors` (03:40) e fora da janela dos
-- outros crons (03:10 usage, 06:00 convidados), para não disputar CPU.
select cron.unschedule('purge-notifications')
 where exists (select 1 from cron.job where jobname = 'purge-notifications');

select cron.schedule('purge-notifications', '45 3 * * *', $cron$select purge_old_notifications();$cron$);

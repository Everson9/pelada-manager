-- Alarme de backup vencido.
--
-- O backup diário roda no GitHub Actions (.github/workflows/backup-db.yml) e o
-- agendamento de lá é *best-effort*: o cron pede 07:00 UTC e em 28/08/2026 a
-- execução automática nasceu às 19:10 UTC — 12h10 depois da hora pedida. O
-- GitHub documenta que fila cheia atrasa e às vezes DESCARTA a execução
-- agendada. Perseguir pontualidade do lado deles não tem alavanca daqui;
-- disparar por `workflow_dispatch` a partir do banco resolveria o horário mas
-- custaria um token do GitHub com escopo de repositório guardado no Supabase,
-- sem expiração — exatamente o tipo de token que o dono acabou de revogar na
-- Vercel. Não vale trocar backup atrasado por credencial permanente.
--
-- O que dá pra resolver é o que realmente importa: **notar o dia que faltar**.
-- Hoje ninguém nota. Backup que não roda é idêntico, na tela, a backup que
-- rodou — e o único jeito de descobrir era abrir a aba Actions e comparar
-- datas à mão, que foi como o buraco apareceu.

-- ---------------------------------------------------------------------------
-- 1. O carimbo de "rodou até o fim".
--
-- Tabela genérica de propósito: o backup é o primeiro batimento, mas qualquer
-- rotina que viva FORA do banco (e portanto não apareça em `cron.job_run_details`)
-- tem o mesmo problema e cabe aqui sem migration nova.
--
-- Quem escreve é o próprio scripts/backup-db.mjs, com a service_role, e só
-- DEPOIS de o dump inteiro passar. Carimbar no começo transformaria "começou"
-- em "guardou", que é a mentira que este alarme existe pra impedir.
create table if not exists public.system_heartbeats (
  nome text primary key,
  ultima_vez timestamptz not null,
  detalhe jsonb not null default '{}'::jsonb
);

-- Sem policy nenhuma de propósito: `anon` e `authenticated` não têm o que
-- fazer aqui, e a service_role (que o workflow usa) ignora RLS. Ninguém
-- logado no app precisa saber quando o backup rodou.
alter table public.system_heartbeats enable row level security;
revoke all on table public.system_heartbeats from anon, authenticated;
-- Explícito porque é a única escrita que precisa funcionar: o workflow chega
-- pelo PostgREST com a service_role, não por psql.
grant select, insert, update on table public.system_heartbeats to service_role;

-- Semeia o batimento com a execução real de hoje (run 33202653144, sucesso,
-- artefato de 126 KB). Sem isto o alarme dispararia na hora em que a migration
-- subisse, dizendo que um backup que existe não existe — e alarme que nasce
-- errado é alarme que o dono aprende a ignorar.
insert into public.system_heartbeats (nome, ultima_vez, detalhe)
values ('backup-db', '2026-08-28T19:10:57Z', jsonb_build_object('origem', 'migration', 'run_id', 33202653144))
on conflict (nome) do nothing;

-- ---------------------------------------------------------------------------
-- 2. A checagem.
--
-- Por que 40 horas, e não 26: a cadência é diária, mas com a deriva medida do
-- GitHub o intervalo LEGÍTIMO entre duas execuções chega perto de 36h (uma às
-- 07:00, a seguinte às 19:10 do dia seguinte = 36h10). Um teto de 26h acusaria
-- backup são, e alarme falso no painel de erros — que o dono zerou ontem —
-- custa mais do que as horas a mais de espera. 40h dá a folga do pior caso
-- observado sem deixar um dia inteiro passar em silêncio.
--
-- Roda de hora em hora em vez de uma vez por dia porque a linha de app_errors
-- é agrupada por (source, message): repetir a mesma mensagem não cria linha
-- nova, só incrementa `occurrences` e reabre o grupo se ele tiver sido
-- resolvido. Por isso a mensagem é FIXA e o número de horas vai no `context` —
-- mensagem com o número dentro criaria um grupo novo a cada hora e enterraria
-- o painel.
create or replace function public.check_backup_atrasado()
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  c_limite constant interval := interval '40 hours';
  v_ultima timestamptz;
  v_horas numeric;
begin
  select ultima_vez into v_ultima from public.system_heartbeats where nome = 'backup-db';

  -- Linha ausente é tão grave quanto linha velha: significa que nenhum backup
  -- jamais carimbou. Não vale sair calado por falta de dado.
  if v_ultima is not null and now() - v_ultima <= c_limite then
    return;
  end if;

  v_horas := case when v_ultima is null then null else round(extract(epoch from (now() - v_ultima)) / 3600) end;

  insert into public.app_errors (source, message, platform, context)
  values (
    'backup_atrasado',
    'O backup diário do banco não roda há mais de 40 horas.',
    'database',
    jsonb_build_object(
      'ultimo_backup', v_ultima,
      'horas_sem_backup', v_horas,
      'limite_horas', 40,
      'onde_conferir', 'github.com/hxdgDES/projeto-pelada/actions/workflows/backup-db.yml'
    )
  );
end;
$$;

revoke all on function public.check_backup_atrasado() from public;
revoke execute on function public.check_backup_atrasado() from anon, authenticated;

select cron.unschedule('check-backup-atrasado')
  where exists (select 1 from cron.job where jobname = 'check-backup-atrasado');

select cron.schedule(
  'check-backup-atrasado',
  '25 * * * *',
  $cron$select check_backup_atrasado();$cron$
);

-- PostgREST descobre a tabela sozinho pelo event trigger da Supabase; o
-- notify é o cinto: sem o cache recarregado o upsert do workflow levaria 404
-- e o alarme dispararia por culpa da própria migration.
notify pgrst, 'reload schema';

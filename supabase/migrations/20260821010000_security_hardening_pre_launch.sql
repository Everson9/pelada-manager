-- Endurecimento de segurança antes do lançamento público.
-- Achados da auditoria de 2026-08-21. Cada bloco é independente e idempotente.

-- ---------------------------------------------------------------------------
-- 1. `profiles` era legível por QUALQUER conta logada.
--
-- A policy antiga (`20260715180000_auth_and_ownership.sql`) era
-- `using (auth.uid() is not null)`. Como a tabela acumulou `full_name`,
-- `apelido`, `nascimento` (data de nascimento), `foto_url` e `posicao`,
-- bastava criar uma conta grátis e paginar `/rest/v1/profiles` pra baixar o
-- nome completo e a data de nascimento de TODOS os usuários da plataforma,
-- sem pertencer a pelada nenhuma. Vazamento de dado pessoal (LGPD).
--
-- Agora: só o próprio perfil, ou o de quem divide alguma pelada com você —
-- que é exatamente o que as telas precisam (todas consultam por uma lista de
-- ids vinda dos membros das próprias peladas: sync.ts, MemberProfileModal,
-- BirthdaysScreenContent, MatchdayScreenContent, MercadoResumoScreenContent).
create or replace function public.shares_pelada_with(target_user_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from members eu
    join members outro on outro.pelada_id = eu.pelada_id
    where eu.user_id = auth.uid()
      and outro.user_id = target_user_id
  );
$$;

revoke all on function public.shares_pelada_with(uuid) from public;
revoke all on function public.shares_pelada_with(uuid) from anon;
grant execute on function public.shares_pelada_with(uuid) to authenticated;

drop policy if exists "anyone authenticated can read profiles" on public.profiles;
drop policy if exists "read own or co-member profiles" on public.profiles;
create policy "read own or co-member profiles" on public.profiles for select
  using (id = auth.uid() or public.shares_pelada_with(id));

-- Índices que a checagem acima usa. Sem eles a policy vira scan em `members`
-- a cada linha de perfil lida.
create index if not exists members_user_id_idx on public.members (user_id);
create index if not exists members_pelada_id_user_id_idx on public.members (pelada_id, user_id);

-- ---------------------------------------------------------------------------
-- 2. Funções de varredura GLOBAL executáveis por qualquer conta logada.
--
-- Todas são `security definer`, iteram sobre TODAS as peladas da plataforma e
-- não checam quem chamou. Um membro comum podia chamá-las via PostgREST e:
--   - encerrar/arquivar rodadas de peladas de terceiros (`auto_close_peladas`);
--   - abrir rodadas em peladas alheias (`auto_open_peladas`);
--   - disparar push/notificação em massa pra gente que não conhece
--     (`check_payment_reminders`, `check_birthdays`, `check_mercado_results`).
-- Também servia de DoS: cada chamada varre a base inteira.
--
-- Elas já rodam por `pg_cron` (`20260812230000_faster_auto_open_close_cron.sql`),
-- que executa como superusuário — o caminho pelo cliente era redundante.
do $$
declare
  fn text;
begin
  foreach fn in array array[
    'auto_open_peladas()',
    'auto_close_peladas()',
    'check_payment_reminders()',
    'check_birthdays()',
    'check_mercado_results()',
    'check_encerramento_warning()'
  ] loop
    begin
      execute format('revoke execute on function public.%s from authenticated', fn);
      execute format('revoke execute on function public.%s from anon', fn);
    exception when undefined_function then
      -- função renomeada/removida numa migration posterior: nada a revogar
      null;
    end;
  end loop;
end $$;

-- ---------------------------------------------------------------------------
-- 3. Helper de SEED continuava chamável por qualquer conta logada.
--
-- `seed_test_participation` (`20260815061000_fix_seed_helper_role_check.sql`)
-- executa `alter table event_participants disable trigger`, que tira um lock
-- ACCESS EXCLUSIVE na tabela inteira — travando a escrita de TODOS os grupos —
-- e desliga as notificações globalmente durante a transação. É ferramenta de
-- semeadura de teste, nunca deveria estar exposta ao app.
do $$
begin
  execute 'revoke all on function public.seed_test_participation(uuid, uuid) from authenticated';
  execute 'revoke all on function public.seed_test_participation(uuid, uuid) from anon';
  execute 'revoke all on function public.seed_test_participation(uuid, uuid) from public';
exception when undefined_function then
  null;
end $$;

-- ---------------------------------------------------------------------------
-- 4. Funções criadas depois de 2026-08-12 sem `revoke ... from anon`.
--
-- Os sweeps de `20260812224000`/`20260812226000` rodaram ANTES delas. Só
-- `revoke from public` não tira o grant que o Supabase dá a `anon` por default
-- privilege — a mesma classe já corrigida duas vezes neste projeto. Hoje elas
-- falham "seguro" porque `auth.uid()` é null, mas a superfície volta a estar
-- aberta e o próximo definer sem guarda interna vaza.
--
-- Lista explícita em vez de sweep genérico: um sweep sobre todas as funções de
-- `public` também revogaria de `anon` alguma função que precise ser chamada
-- ANTES do login (checagem de e-mail no cadastro, por exemplo) e quebraria o
-- cadastro em produção. Aqui só entram as nomeadas na auditoria.
do $$
declare
  fn text;
begin
  foreach fn in array array[
    'list_my_pending_invites()',
    'accept_pelada_invite(uuid)',
    'decline_pelada_invite(uuid)',
    'admin_get_subscription_details()'
  ] loop
    begin
      execute format('revoke execute on function public.%s from anon', fn);
    exception when undefined_function then
      null;
    end;
  end loop;
end $$;

-- ---------------------------------------------------------------------------
-- 5. Escrita financeira/classificação não amarrava `member_id` ao `pelada_id`.
--
-- O `with check` só exigia ser organizador Pro da pelada informada, e não havia
-- FK composta. Dono de uma pelada Pro qualquer (criar pelada é grátis) podia
-- inserir uma linha com o `member_id` de OUTRA pelada. A vítima passava a ver
-- na própria conta uma mensalidade em aberto de um grupo que não é dela (o
-- SELECT "members read own monthly payments" filtra só por `member_id`), e o
-- `trg_sync_monthly_delinquency` transformava isso em flag de inadimplência.
drop policy if exists "organizers insert monthly payments" on public.mensalista_pagamentos;
create policy "organizers insert monthly payments" on public.mensalista_pagamentos for insert
  with check (
    is_pelada_organizer(pelada_id) and is_pelada_pro(pelada_id)
    and exists (select 1 from members m where m.id = member_id and m.pelada_id = mensalista_pagamentos.pelada_id)
  );
drop policy if exists "organizers update monthly payments" on public.mensalista_pagamentos;
create policy "organizers update monthly payments" on public.mensalista_pagamentos for update
  using (is_pelada_organizer(pelada_id) and is_pelada_pro(pelada_id))
  with check (
    is_pelada_organizer(pelada_id) and is_pelada_pro(pelada_id)
    and exists (select 1 from members m where m.id = member_id and m.pelada_id = mensalista_pagamentos.pelada_id)
  );

drop policy if exists "organizers insert diarista payments" on public.diarista_pagamentos;
create policy "organizers insert diarista payments" on public.diarista_pagamentos for insert
  with check (
    is_pelada_organizer(pelada_id) and is_pelada_pro(pelada_id)
    and exists (select 1 from members m where m.id = member_id and m.pelada_id = diarista_pagamentos.pelada_id)
  );
drop policy if exists "organizers update diarista payments" on public.diarista_pagamentos;
create policy "organizers update diarista payments" on public.diarista_pagamentos for update
  using (is_pelada_organizer(pelada_id) and is_pelada_pro(pelada_id))
  with check (
    is_pelada_organizer(pelada_id) and is_pelada_pro(pelada_id)
    and exists (select 1 from members m where m.id = member_id and m.pelada_id = diarista_pagamentos.pelada_id)
  );

drop policy if exists "organizers insert skill ratings" on public.member_skill_ratings;
create policy "organizers insert skill ratings" on public.member_skill_ratings for insert
  with check (
    is_pelada_organizer(pelada_id) and is_pelada_pro(pelada_id)
    and exists (select 1 from members m where m.id = member_id and m.pelada_id = member_skill_ratings.pelada_id)
  );
drop policy if exists "organizers update skill ratings" on public.member_skill_ratings;
create policy "organizers update skill ratings" on public.member_skill_ratings for update
  using (is_pelada_organizer(pelada_id) and is_pelada_pro(pelada_id))
  with check (
    is_pelada_organizer(pelada_id) and is_pelada_pro(pelada_id)
    and exists (select 1 from members m where m.id = member_id and m.pelada_id = member_skill_ratings.pelada_id)
  );

-- ---------------------------------------------------------------------------
-- 6. `set_updated_at_now()` sem `search_path` fixo — única função que escapou
-- do hardening de `20260812227000_lock_function_search_paths.sql`.
create or replace function public.set_updated_at_now()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

-- ---------------------------------------------------------------------------
-- 8. Congelamento Pro só valia em UPDATE — o INSERT passava por fora.
--
-- `20260815045000_pro_settings_freeze_trigger.sql` criou o trigger como
-- `before update on peladas`. Como criar pelada é grátis, qualquer conta podia
-- inserir a linha JÁ com todos os ajustes pagos ligados (modo mensalista,
-- limites, valores, dia de cobrança, automações, transparência do caixa e os
-- três ajustes de sorteio). Pior: o trigger de update então PROTEGIA esses
-- valores pra sempre, porque ele congela as colunas numéricas nas duas
-- direções. Resultado: pelada free com a superfície Pro inteira, permanente.
--
-- A função passa a tratar INSERT como "tudo desligado antes": em pelada sem
-- assinatura, toda coluna paga nasce no padrão.
create or replace function trg_freeze_pro_settings()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  anterior peladas%rowtype;
begin
  if is_pelada_pro(new.id) then
    return new;
  end if;

  if tg_op = 'INSERT' then
    -- Não há linha anterior: o "estado de origem" de uma pelada free é o
    -- padrão de cada coluna paga.
    anterior.auto_abertura_enabled := false;
    anterior.auto_encerramento_enabled := false;
    anterior.mensalista_mode := false;
    anterior.mensalista_limit_enabled := false;
    anterior.financeiro_transparente := false;
    anterior.mensalista_limit := null;
    anterior.diarista_limit := null;
    anterior.mensalista_valor := null;
    anterior.mensalista_vencimento_dia := null;
    anterior.mensalista_cobranca_dia := null;
    anterior.sorteio_classificacao_enabled := false;
    anterior.sorteio_mensalista_prioridade := false;
    anterior.sorteio_mensalista_cutoff_hora := null;
    anterior.sorteio_ordem_chegada_enabled := true;
  else
    anterior := old;
  end if;

  -- Toggles: bloqueia desligado → ligado, libera o caminho de saída.
  if new.auto_abertura_enabled and not anterior.auto_abertura_enabled then
    new.auto_abertura_enabled := anterior.auto_abertura_enabled;
  end if;
  if new.auto_encerramento_enabled and not anterior.auto_encerramento_enabled then
    new.auto_encerramento_enabled := anterior.auto_encerramento_enabled;
  end if;
  if new.mensalista_mode and not anterior.mensalista_mode then
    new.mensalista_mode := anterior.mensalista_mode;
  end if;
  if new.mensalista_limit_enabled and not anterior.mensalista_limit_enabled then
    new.mensalista_limit_enabled := anterior.mensalista_limit_enabled;
  end if;
  if new.financeiro_transparente and not anterior.financeiro_transparente then
    new.financeiro_transparente := anterior.financeiro_transparente;
  end if;

  -- Valores dependentes de recurso pago: congelados nas duas direções.
  new.mensalista_limit := anterior.mensalista_limit;
  new.diarista_limit := anterior.diarista_limit;
  new.mensalista_valor := anterior.mensalista_valor;
  new.mensalista_vencimento_dia := anterior.mensalista_vencimento_dia;
  new.mensalista_cobranca_dia := anterior.mensalista_cobranca_dia;

  -- Ajustes de sorteio: congelados nas duas direções (ver migration original).
  new.sorteio_classificacao_enabled := anterior.sorteio_classificacao_enabled;
  new.sorteio_mensalista_prioridade := anterior.sorteio_mensalista_prioridade;
  new.sorteio_mensalista_cutoff_hora := anterior.sorteio_mensalista_cutoff_hora;
  new.sorteio_ordem_chegada_enabled := anterior.sorteio_ordem_chegada_enabled;

  -- Fora do congelamento de propósito: auto_abertura_last_fired_at,
  -- default_hora_fim, auto_abertura_dia_semana e auto_abertura_hora — ver a
  -- justificativa completa em 20260815045000.

  return new;
end;
$$;

drop trigger if exists freeze_pro_settings on peladas;
create trigger freeze_pro_settings
  before insert or update on peladas
  for each row execute function trg_freeze_pro_settings();

-- ---------------------------------------------------------------------------
-- 9. `pelada_history` aceitava a mesma rodada arquivada N vezes.
--
-- Não havia unique em `event_id`, e `archive_pelada_history` é chamável por
-- membro comum no caminho de encerramento automático. Cada chamada repetida
-- duplicava a rodada e SOMAVA de novo gols/assistências de todo mundo no
-- ranking da temporada.
--
-- Criado com guarda: se a produção já tiver duplicata, a migration não quebra —
-- avisa e segue, e a limpeza fica pra decisão manual (apagar histórico é
-- destrutivo demais pra fazer sozinho aqui).
do $$
begin
  create unique index if not exists pelada_history_event_id_unique
    on public.pelada_history (event_id)
    where event_id is not null;
exception when unique_violation then
  raise warning 'pelada_history já contém event_id duplicado — índice único NÃO criado. Limpar as duplicatas e recriar o índice manualmente.';
end $$;

-- ---------------------------------------------------------------------------
-- 7. `pelada_organizers` invisível pra membro comum (correção de UX, não de
-- segurança): ninguém conseguia ver quem é a diretoria da própria pelada.
drop policy if exists "read pelada organizers" on public.pelada_organizers;
create policy "read pelada organizers" on public.pelada_organizers for select
  using (is_pelada_organizer(pelada_id) or is_pelada_member(pelada_id));

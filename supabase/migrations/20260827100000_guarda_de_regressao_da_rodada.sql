-- A rodada não anda pra trás sozinha.
--
-- Spec: `.specs/features/sync-guarda-de-concorrencia/spec.md` (SGC-01 a SGC-03).
--
-- Toda a vida da rodada viaja num upsert CEGO (`sync.ts:766`): o aparelho monta
-- a linha inteira de `events` a partir do que tem na memória e manda, sem olhar
-- o que já está no banco. Quem escreve por último manda.
--
-- Nas outras tabelas o pior caso é perder uma edição. Aqui o pior caso é voltar
-- a rodada no tempo — e voltar apaga presença, times e estatísticas do dia. É
-- exatamente o que `UNDO_START_MATCH_DAY` faz quando o organizador pede; a
-- diferença é que aqui ninguém pediu.
--
-- O gatilho é banal: celular carrega a rodada `aberta` na sexta e vai pro
-- bolso; o PC começa a partida no sábado; o celular volta e QUALQUER edição
-- dele (marcar um pagamento, mudar um nome) manda o `events` velho junto,
-- porque o push manda a rodada inteira mesmo quando o que mudou não é ela.

-- ---------------------------------------------------------------------------
-- 1. A ordem do ciclo de vida, escrita uma vez só.
--
-- `status` é `text` e aceita nulo (linhas antigas). Nulo devolve nulo de
-- propósito: sem saber onde a rodada está, o gatilho não tem base pra chamar
-- nada de regressão, e chutar seria pior do que não opinar.
create or replace function rodada_fase(p_status text)
returns integer
language sql
immutable
set search_path = public
as $$
  select case p_status
    when 'rascunho'   then 0
    when 'aberta'     then 1
    when 'em_jogo'    then 2
    when 'finalizada' then 3
    else null
  end;
$$;

-- ---------------------------------------------------------------------------
-- 2. A porta pra quem TEM o direito de voltar.
--
-- `set local` não serve aqui: ele vive uma transação, e a autorização e a
-- escrita chegam em transações diferentes (o cliente chama a RPC e só depois o
-- PostgREST manda o upsert). Então a permissão vira um bilhete com validade,
-- gravado na própria linha e consumido pelo gatilho no primeiro uso.
alter table events
  add column if not exists regressao_autorizada_ate timestamptz;

comment on column events.regressao_autorizada_ate is
  'Bilhete de uso único pra desfazer início / cancelar abertura. Emitido por autorizar_regressao_da_rodada() e consumido pelo gatilho de guarda.';

create or replace function autorizar_regressao_da_rodada(p_event_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_pelada_id uuid;
begin
  select pelada_id into v_pelada_id from events where id = p_event_id;
  if v_pelada_id is null then
    raise exception 'Rodada não encontrada';
  end if;

  -- Hoje esta checagem só existe no cliente (`canManageActivePelada`). O botão
  -- mais destrutivo do app passa a ter autorização no servidor — ganho que vem
  -- de graça junto com a guarda.
  if not is_pelada_organizer(v_pelada_id) then
    raise exception 'Só dono ou diretoria pode desfazer o início da rodada';
  end if;

  -- Dois minutos: folga pra rede ruim, curto o bastante pra um bilhete
  -- esquecido não virar uma janela aberta.
  update events set regressao_autorizada_ate = now() + interval '2 minutes'
   where id = p_event_id;
end;
$$;

revoke all on function autorizar_regressao_da_rodada(uuid) from public;
revoke execute on function autorizar_regressao_da_rodada(uuid) from anon;
grant execute on function autorizar_regressao_da_rodada(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- 2b. `app_errors` passa a aceitar erro nascido no próprio banco.
--
-- O CHECK de `platform` só conhecia 'web', 'native' e 'edge-function'. A guarda
-- abaixo registra do lado do banco, e enfiar isso em 'edge-function' mentiria
-- sobre a origem — justo no campo que o /admin usa pra filtrar. Aditivo: nada
-- que já existe muda de valor.
alter table app_errors drop constraint if exists app_errors_platform_check;
alter table app_errors add constraint app_errors_platform_check
  check (platform in ('web', 'native', 'edge-function', 'database'));

-- ---------------------------------------------------------------------------
-- 3. A guarda.
--
-- Ela IGNORA as colunas que regridem em vez de abortar o update inteiro. Abortar
-- seria mais puro e é a escolha errada: o aparelho atrasado perderia a edição
-- que ele de fato fez, e o usuário veria um erro por causa de uma linha que
-- nem tocou. Assim o pagamento entra e a rodada fica onde estava.
--
-- Toda regressão bloqueada vira linha em `app_errors`. Sem isso, um caminho
-- legítimo que eu não previ pararia de funcionar EM SILÊNCIO — o pior tipo de
-- falha, e o que este projeto mais colecionou.
create or replace function trg_events_guarda_de_regressao()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_fase_antes int := rodada_fase(old.status);
  v_fase_depois int := rodada_fase(new.status);
  v_regride boolean;
  v_motivo text;
begin
  -- Bilhete válido: deixa passar e queima o bilhete no mesmo movimento, pra
  -- ele valer uma vez só mesmo dentro da janela de dois minutos.
  if old.regressao_autorizada_ate is not null and old.regressao_autorizada_ate > now() then
    new.regressao_autorizada_ate := null;
    return new;
  end if;

  -- Fase pra frente libera tudo. É o que faz "Finalizar pelada" continuar
  -- funcionando: ela vai de `em_jogo` pra `finalizada` e, no caminho, solta
  -- `roster_closed` — que fora desse contexto seria justamente uma regressão.
  if v_fase_antes is not null and v_fase_depois is not null and v_fase_depois > v_fase_antes then
    return new;
  end if;

  v_regride := false;

  if v_fase_antes is not null and v_fase_depois is not null and v_fase_depois < v_fase_antes then
    v_regride := true;
    v_motivo := format('status %s -> %s', old.status, new.status);
  elsif old.roster_closed and not coalesce(new.roster_closed, false) then
    v_regride := true;
    v_motivo := 'roster_closed true -> false';
  elsif old.match_day_started_at is not null and new.match_day_started_at is null then
    v_regride := true;
    v_motivo := 'match_day_started_at deixou de existir';
  elsif coalesce(new.matches_played, 0) < coalesce(old.matches_played, 0) then
    v_regride := true;
    v_motivo := format('matches_played %s -> %s', old.matches_played, new.matches_played);
  end if;

  if not v_regride then
    return new;
  end if;

  -- O ciclo de vida volta inteiro, não campo a campo. `match_state` e
  -- `match_history` entram junto porque um aparelho atrasado que regride o
  -- status também está trazendo a partida velha — e comparar jsonb pra decidir
  -- "isso é mais novo?" não tem resposta honesta.
  new.status                  := old.status;
  new.roster_closed           := old.roster_closed;
  new.match_day_started_at    := old.match_day_started_at;
  new.matches_played          := old.matches_played;
  new.match_state             := old.match_state;
  new.match_history           := old.match_history;
  new.regressao_autorizada_ate := old.regressao_autorizada_ate;

  begin
    insert into app_errors (source, message, platform, user_id, pelada_id, context)
    values (
      'sync_regressao_bloqueada',
      'Rodada tentou voltar no tempo sem autorização: ' || v_motivo,
      'database',
      auth.uid(),
      old.pelada_id,
      jsonb_build_object('event_id', old.id, 'motivo', v_motivo)
    );
  exception when others then
    raise warning 'guarda de regressao: nao consegui registrar em app_errors: %', sqlerrm;
  end;

  return new;
end;
$$;

drop trigger if exists events_guarda_de_regressao on events;
create trigger events_guarda_de_regressao
  before update on events
  for each row execute function trg_events_guarda_de_regressao();

-- `app_errors.user_id` tem default `auth.uid()` e a policy de INSERT exige que
-- a linha seja do próprio usuário — mas o gatilho é `security definer` e roda
-- por fora do RLS, então a linha do servidor entra mesmo quando `auth.uid()` é
-- nulo (escrita vinda do cron, por exemplo).

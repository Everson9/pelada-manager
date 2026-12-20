-- Massa de teste para o UAT do gating Pro: uma pelada FREE espelhando a
-- `Pelada Teste` (que é Pro por linha manual em `subscriptions`). O valor do
-- teste está em comparar as duas lado a lado com as MESMAS contas — free
-- bloqueia com upsell legível, Pro segue igual.
--
-- Por que isso é uma migration e não um script: semear exige desligar
-- gatilho de notificação dentro de uma transação, e nenhum caminho de
-- PostgREST faz isso. Sem desligar, inserir ~29 confirmações dispararia
-- notificação e PUSH REAL pro dono — a lição de 2026-08-14 (item 14 do
-- STATE.md), quando uma marcação em massa gerou ~1000 pushes.
--
-- DUAS GUARDAS pra isso não virar lixo permanente:
--   1. só roda se `invite_code = 'TESTE1'` existir — num ambiente novo
--      (staging futuro, reset) a pelada de origem não existe e a migration é
--      um no-op silencioso;
--   2. não repete se `TESTEFREE` já existir.
--
-- Para limpar depois: `delete from peladas where invite_code = 'TESTEFREE'`
-- (cascateia members, events e event_participants). As CONTAS não saem
-- junto — elas são compartilhadas com a Pelada Teste, some só o vínculo.
do $$
declare
  v_src uuid;
  v_new uuid := gen_random_uuid();
  v_event uuid := gen_random_uuid();
begin
  select id into v_src from peladas where invite_code = 'TESTE1';
  if v_src is null then
    raise notice 'Pelada Teste (TESTE1) não existe nesta base — seed ignorado.';
    return;
  end if;
  if exists (select 1 from peladas where invite_code = 'TESTEFREE') then
    raise notice 'Pelada Teste Free já existe — seed ignorado.';
    return;
  end if;

  -- Copia a configuração inteira da pelada de origem via tabela temporária,
  -- em vez de listar coluna por coluna: qualquer coluna adicionada depois
  -- vem junto sozinha, sem esta migration precisar saber o schema todo.
  create temp table _seed_pelada on commit drop as
    select * from peladas where id = v_src;

  update _seed_pelada set
    id = v_new,
    name = 'Pelada Teste Free',
    invite_code = 'TESTEFREE',
    crest_url = null,
    -- FREE de verdade: nada de recurso pago ligado. Sem assinatura nenhuma
    -- criada pra este id, `is_pelada_pro` devolve falso.
    mensalista_mode = false,
    mensalista_limit_enabled = false,
    mensalista_limit = null,
    diarista_limit = null,
    mensalista_valor = null,
    mensalista_vencimento_dia = null,
    mensalista_cobranca_dia = null,
    financeiro_transparente = false,
    auto_abertura_enabled = false,
    auto_abertura_last_fired_at = null,
    auto_encerramento_enabled = false,
    sorteio_classificacao_enabled = true,
    sorteio_mensalista_prioridade = false,
    sorteio_mensalista_cutoff_hora = null;
  -- sorteio_classificacao_enabled fica TRUE de propósito: é o caso que prova
  -- a camada de "valor efetivo" do cliente. A coluna diz ligado, a pelada é
  -- free, e o sorteio tem que ignorar a classificação assim mesmo.

  insert into peladas select * from _seed_pelada;

  -- Membros com conta (convidados da pelada de origem ficam de fora: são
  -- temporários por natureza). Todos entram como DIARISTA — pelada free
  -- organiza sem modo mensalista.
  create temp table _seed_members on commit drop as
    select * from members where pelada_id = v_src and user_id is not null and not coalesce(is_guest, false);

  update _seed_members set
    id = gen_random_uuid(),
    pelada_id = v_new,
    tier = 'diarista',
    bloqueado = false,
    inadimplente_bloqueado = false,
    mensalista_desde = null,
    mensalista_suspenso = false,
    -- FK pra members(id) da pelada de ORIGEM: os ids novos não existem lá, e
    -- convidado nem é copiado. Zerar evita violar a referência.
    convidado_por_member_id = null,
    -- Estatísticas vieram da rodada já finalizada da pelada de origem.
    -- Pelada nova começa zerada.
    gols = 0, assistencias = 0, faltas = 0, desarmes = 0, defesas_dificeis = 0;
  -- posicao_override e goleiro_override são preservados de propósito: sem
  -- eles a pelada free não teria goleiro e o modo goleiro ficaria sem teste.

  insert into members select * from _seed_members;

  -- Rodada aberta pra amanhã, mesmos padrões da pelada.
  insert into events (id, pelada_id, date, hora, hora_fim, local, status, capacidade, aberta_em)
  select
    v_event, v_new,
    to_char(timezone('America/Recife', now())::date + 1, 'DD/MM/YYYY'),
    coalesce(p.default_hora, '20:00'),
    p.default_hora_fim,
    coalesce(p.default_local, 'Quadra de teste'),
    'aberta',
    p.default_capacidade,
    now()
  from peladas p where p.id = v_new;

  -- Confirmações em massa SEM notificação/push. O gatilho é reativado no
  -- fim; se algo abaixo falhar, o rollback da transação devolve a tabela com
  -- o gatilho ligado do mesmo jeito.
  alter table event_participants disable trigger notify_on_confirmation;

  insert into event_participants (event_id, member_id, status, confirmou_em, pagou_em)
  select v_event, m.id, 'confirmado', now(), now()
  from members m where m.pelada_id = v_new;

  alter table event_participants enable trigger notify_on_confirmation;

  raise notice 'Pelada Teste Free criada: % (convite TESTEFREE)', v_new;
end $$;

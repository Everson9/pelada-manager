-- Os AJUSTES do Tribunal entram no congelamento Pro. O Tribunal, não.
--
-- Decisão do dono (2026-08-21), depois de perguntar se dava pra limitar o
-- Tribunal pra atrair assinatura de pelada. A recomendação aceita foi: cobrar
-- a configuração, deixar o Tribunal livre.
--
-- O raciocínio, registrado porque é uma decisão de produto e não de código: o
-- Tribunal é o que faz o grupo abrir o app depois do jogo, e pelada free é o
-- funil que vira pelada paga — ninguém assina um app que o grupo dele não usa.
-- O padrão do que já é Pro (caixa, cobranças, ranking, automações, bloqueio de
-- inadimplente) é dor de ORGANIZADOR; o que é livre é diversão de JOGADOR.
-- Cobrar de quem tem a dor funciona; cobrar da diversão do grupo tira o hábito
-- antes de existir alguém pra cobrar.
--
-- Pelada free continua com Tribunal funcionando nos padrões: 5 estrelas,
-- 5 horas de votação e contestação ligada.
--
-- Corpo idêntico ao de 20260821010000 (item 8), acrescentando só as três
-- colunas do Tribunal. Elas entram no congelamento de VALOR (as duas direções),
-- não no de toggle: são configuração, não um recurso que se liga.
--
-- Cuidado que decide a migration: `mercado_stars_scale`,
-- `mercado_voting_window_hours` e `contestar_stats_enabled` são `not null`.
-- No ramo INSERT, o "estado de origem" precisa ser o DEFAULT real de cada uma
-- (5, 5, true) — herdar nulo como as colunas opcionais faria criar pelada
-- estourar violação de not-null.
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
    -- Tribunal: os DEFAULTS reais das colunas, não nulo — elas são not null.
    anterior.mercado_stars_scale := 5;
    anterior.mercado_voting_window_hours := 5;
    anterior.contestar_stats_enabled := true;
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

  -- Ajustes do Tribunal: congelados nas duas direções. O Tribunal em si não
  -- depende de nenhuma delas pra funcionar — os padrões já são valores úteis.
  new.mercado_stars_scale := anterior.mercado_stars_scale;
  new.mercado_voting_window_hours := anterior.mercado_voting_window_hours;
  new.contestar_stats_enabled := anterior.contestar_stats_enabled;

  -- Fora do congelamento de propósito: auto_abertura_last_fired_at,
  -- default_hora_fim, auto_abertura_dia_semana e auto_abertura_hora — ver a
  -- justificativa completa em 20260815045000.

  return new;
end;
$$;

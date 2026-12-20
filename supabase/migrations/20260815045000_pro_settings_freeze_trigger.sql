-- Gating do plano Pro no servidor — camada 3: configurações da pelada.
--
-- Várias configurações são de features pagas (modo mensalista e seus limites,
-- ajustes de sorteio, abertura/encerramento automáticos, transparência do
-- caixa). Sem isso aqui, uma pelada free poderia ligar qualquer uma delas
-- escrevendo direto na tabela — a policy de update de `peladas` só olha
-- organizador.
--
-- POR QUE PRESERVA EM VEZ DE RECUSAR: `pushState` (src/state/sync.ts) reenvia
-- a LINHA INTEIRA da pelada a cada mudança de estado, não só o campo editado.
-- Um `raise exception` aqui transformaria qualquer deriva de um campo que o
-- usuário nem tocou numa falha de sincronia — e o histórico deste projeto já
-- mostrou o estrago que erro de push causa (incidente de 2026-08-12). Então o
-- trigger devolve o valor antigo em silêncio: a escrita "não pega", nada
-- quebra, e a interface é responsável por nunca oferecer o controle (ProLock).
--
-- DESLIGAR É SEMPRE PERMITIDO. Quem já estava com um recurso ligado pode
-- sair dele; o que não pode é entrar. Isso é o que sustenta o congelamento
-- do modo mensalista decidido pelo dono: pelada free que já usa mensalista
-- continua usando, sem poder mexer nas vagas nem religar depois de desligar.

create or replace function trg_freeze_pro_settings()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if is_pelada_pro(new.id) then
    return new;
  end if;

  -- Toggles: bloqueia desligado → ligado, libera o caminho de saída.
  if new.auto_abertura_enabled and not old.auto_abertura_enabled then
    new.auto_abertura_enabled := old.auto_abertura_enabled;
  end if;
  if new.auto_encerramento_enabled and not old.auto_encerramento_enabled then
    new.auto_encerramento_enabled := old.auto_encerramento_enabled;
  end if;
  if new.mensalista_mode and not old.mensalista_mode then
    new.mensalista_mode := old.mensalista_mode;
  end if;
  if new.mensalista_limit_enabled and not old.mensalista_limit_enabled then
    new.mensalista_limit_enabled := old.mensalista_limit_enabled;
  end if;
  if new.financeiro_transparente and not old.financeiro_transparente then
    new.financeiro_transparente := old.financeiro_transparente;
  end if;

  -- Valores dependentes de recurso pago: congelados nas duas direções. Não há
  -- "caminho de saída" a preservar num limite ou num dia de cobrança — quem
  -- quiser parar de usar desliga o modo acima.
  new.mensalista_limit := old.mensalista_limit;
  new.diarista_limit := old.diarista_limit;
  new.mensalista_valor := old.mensalista_valor;
  new.mensalista_vencimento_dia := old.mensalista_vencimento_dia;
  new.mensalista_cobranca_dia := old.mensalista_cobranca_dia;

  -- Ajustes de sorteio: congelados nas duas direções de propósito. Em pelada
  -- free o valor efetivo é forçado no cliente (padrão: ordem de chegada
  -- ligada, classificação e prioridade de mensalista desligadas), então
  -- deixar a coluna mudar só criaria divergência entre o que está salvo e o
  -- que acontece no sorteio.
  new.sorteio_classificacao_enabled := old.sorteio_classificacao_enabled;
  new.sorteio_mensalista_prioridade := old.sorteio_mensalista_prioridade;
  new.sorteio_mensalista_cutoff_hora := old.sorteio_mensalista_cutoff_hora;
  new.sorteio_ordem_chegada_enabled := old.sorteio_ordem_chegada_enabled;

  -- Fora do congelamento de propósito:
  --   auto_abertura_last_fired_at — escrita da própria automação;
  --   default_hora_fim — horário de término da pelada, usado na exibição e no
  --     encerramento MANUAL, que é free;
  --   auto_abertura_dia_semana / auto_abertura_hora — apesar do nome, essas
  --     duas não são exclusivas da automação: a aba Geral usa o dia da semana
  --     pra pré-preencher a data de "Marcar pelada" numa pelada semanal fixa,
  --     que é free. Congelá-las quebraria esse preenchimento. Sozinhas não
  --     abrem nada — quem dispara a automação é auto_abertura_enabled, esse
  --     sim bloqueado acima.

  return new;
end;
$$;

drop trigger if exists freeze_pro_settings on peladas;
create trigger freeze_pro_settings
  before update on peladas
  for each row execute function trg_freeze_pro_settings();

revoke all on function trg_freeze_pro_settings() from public;
revoke execute on function trg_freeze_pro_settings() from anon;
revoke execute on function trg_freeze_pro_settings() from authenticated;

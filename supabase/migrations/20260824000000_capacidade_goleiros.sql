-- Capacidade de goleiro separada da capacidade de linha.
--
-- Hoje `events.capacidade` é um número só e os goleiros contam dentro dele.
-- `goleiro_limit` não abre vaga — ele só decide quantos MANTÊM a função de
-- goleiro no sorteio, e o excedente vira jogador de linha.
--
-- O dono, em campo (2026-08-22): *"o goleiro ter contagem à parte, não a
-- capacidade somar com isso, senão vai quebrar sempre"*. Ele queria 23 de linha
-- + 3 goleiros, configurou 25, e passou a recalcular o número toda semana —
-- quando esquecia, alguém legítimo caía na espera.
--
-- Ver `.specs/features/capacidade-goleiro-separada/spec.md`.

-- **Default 0 = "sem separação", que é exatamente o comportamento atual.**
-- Com cota zero o pré-passe de reserva não roda e `capacidade` segue valendo
-- como o total de sempre (CAP-04). O cliente cai pra `goleiroLimit` enquanto a
-- coluna for nula, então a COTA de uma pelada que já usa modo goleiro não muda.
--
-- Uma coisa muda, e é de propósito (CAP-02): o goleiro ALÉM da cota passa a
-- disputar vaga de linha em vez de esperar uma vaga de gol que não vai abrir.
-- Numa pelada com 4 goleiros e cota 3, o quarto passa a ocupar vaga de linha.
--
-- Quando a cota é maior que zero, `capacidade` passa a significar capacidade de
-- LINHA, e o total que o organizador combina com a quadra é a soma dos dois.
alter table events
  add column if not exists capacidade_goleiros integer
  check (capacidade_goleiros is null or capacidade_goleiros >= 0);

alter table peladas
  add column if not exists default_capacidade_goleiros integer
  check (default_capacidade_goleiros is null or default_capacidade_goleiros >= 0);

-- Fora do congelamento de colunas pagas de
-- `20260821140000_ajustes_tribunal_sao_pro.sql`: capacidade não é recurso Pro —
-- `default_capacidade` nunca foi — e travá-la impediria uma pelada free de
-- ajustar quantas pessoas cabem na própria quadra.

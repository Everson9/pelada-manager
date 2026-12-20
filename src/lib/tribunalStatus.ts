/**
 * Em que pé está o Tribunal de uma rodada.
 *
 * "Votação encerrada" e "Tribunal finalizado" deixaram de ser a mesma coisa
 * (spec `tribunal-fechamento`): o relógio fecha a votação, mas uma contestação
 * pendente segura a finalização — e, com ela, a próxima pelada. Quem decide
 * isso é a diretoria, e é justamente por isso que a rodada não pode fechar
 * sozinha por cima do pedido de correção.
 */
export type TribunalStatus =
  | { fase: 'votando'; revisao: boolean }
  | { fase: 'esperando_diretoria'; pendentes: number }
  | { fase: 'finalizado' };

export function tribunalStatus(input: {
  /** `voting_closes_at` da rodada. */
  fechaEm: string;
  /** `review_started_at` — quando o último votante concluiu. */
  revisaoComecouEm?: string | null;
  /** Contestações ainda sem decisão da diretoria. */
  pendentes: number;
  /** Injetável pra teste; o relógio real por padrão. */
  agora?: Date;
}): TribunalStatus {
  const agora = input.agora ?? new Date();
  const votacaoAberta = agora < new Date(input.fechaEm);
  if (votacaoAberta) return { fase: 'votando', revisao: !!input.revisaoComecouEm };
  if (input.pendentes > 0) return { fase: 'esperando_diretoria', pendentes: input.pendentes };
  return { fase: 'finalizado' };
}

/** A próxima pelada só pode ser marcada com o Tribunal finalizado. */
export function podeMarcarProximaPelada(status: TribunalStatus): boolean {
  return status.fase === 'finalizado';
}

/**
 * A votação nunca chegou a abrir.
 *
 * `archive_pelada_history` grava `voting_closes_at = now()` ao criar a rodada e
 * só estende a janela se houver **pelo menos 2 jogadores com conta** nela. Sem
 * eleitorado, os dois carimbos ficam idênticos e o Tribunal nasce fechado — sem
 * nada na tela dizendo por quê.
 *
 * Foi o que o dono viu em 22/08 e descreveu como "fechou sozinho do nada": ali
 * passou raspando (7 votantes), mas uma pelada pequena, ou em fase de teste com
 * quase todo mundo sem conta, cai nisso **sempre**.
 *
 * Não precisa de coluna nova: `finished_at` e `voting_closes_at` são gravados na
 * mesma instrução, então serem iguais já é o marcador. `<=` em vez de `===` por
 * causa de precisão de carimbo entre banco e cliente.
 *
 * Ver `.specs/features/tribunal-eleitorado-e-resultado/spec.md` (TER-03).
 */
export function nasceuFechada(input: { fechaEm: string; terminouEm: string }): boolean {
  const fecha = new Date(input.fechaEm).getTime();
  const termina = new Date(input.terminouEm).getTime();
  if (!Number.isFinite(fecha) || !Number.isFinite(termina)) return false;
  return fecha <= termina;
}

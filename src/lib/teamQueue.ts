import type { Participant } from '@/src/state/types';
import { priorityOrder } from '@/src/lib/drawOrder';

/**
 * Fila de times, para a pelada de times fechados.
 *
 * **A fila não é armazenada — é derivada.** Criar um `event.teamQueue` seria um
 * segundo lugar guardando a mesma verdade, e é assim que nascem as divergências
 * de estado que este projeto já pagou caro em 08-12 e 08-15.
 *
 * A posição de um time é o menor `queuePosition` entre seus membros — e
 * `RECORD_RESULT` já dá `queuePosition` sequencial a quem sai da quadra. Grupo
 * que nunca entrou tem todos os membros com `queuePosition` null e vai para a
 * frente.
 *
 * O que faz o modelo fechar: quando um time pega emprestado e depois perde, os
 * emprestados recebem `queuePosition` novo JUNTO com o novo time (e já com o
 * `groupLabel` de lá), enquanto o time de origem mantém o número antigo e
 * continua à frente. **O buraco gira sozinho**, sem nenhuma lógica de rotação
 * escrita à mão.
 *
 * Ver `.specs/features/times-fechados/design.md`.
 */

export type TeamQueueEntry = {
  groupLabel: number;
  memberIds: string[];
  /** null = nunca entrou em quadra nesta rodada. */
  waitingSince: number | null;
  size: number;
};

function groupsOf(participants: Participant[]): Map<number, Participant[]> {
  const groups = new Map<number, Participant[]>();
  for (const p of participants) {
    if (p.groupLabel == null) continue;
    const current = groups.get(p.groupLabel);
    if (current) current.push(p);
    else groups.set(p.groupLabel, [p]);
  }
  return groups;
}

/**
 * Os times esperando, na ordem em que entram.
 *
 * Times em quadra (algum membro com `teamId`) ficam de fora — eles não estão
 * na fila, estão jogando.
 */
export function teamQueueOrder(participants: Participant[]): TeamQueueEntry[] {
  const entries: TeamQueueEntry[] = [];
  for (const [groupLabel, members] of groupsOf(participants)) {
    // Um grupo com alguém em quadra está jogando, não esperando.
    if (members.some((p) => p.teamId != null)) continue;
    const positions = members
      .map((p) => p.queuePosition)
      .filter((q): q is number => q != null);
    entries.push({
      groupLabel,
      memberIds: members.map((p) => p.memberId),
      waitingSince: positions.length > 0 ? Math.min(...positions) : null,
      size: members.length,
    });
  }
  // Nunca jogou vem primeiro, por número do grupo. Depois, quem saiu da quadra
  // antes volta antes — mesmo princípio de `drawOrder.priorityOrder`.
  return entries.sort((a, b) => {
    if (a.waitingSince == null && b.waitingSince == null) return a.groupLabel - b.groupLabel;
    if (a.waitingSince == null) return -1;
    if (b.waitingSince == null) return 1;
    return a.waitingSince - b.waitingSince;
  });
}

/** Quantos jogadores faltam para o grupo completar `teamSize`. */
export function missingFor(participants: Participant[], groupLabel: number, teamSize: number): number {
  const members = groupsOf(participants).get(groupLabel) ?? [];
  return Math.max(0, teamSize - members.length);
}

/**
 * De quem puxar para completar `groupLabel`: os membros do **próximo grupo da
 * fila**, nunca de um mais distante.
 *
 * > *"Esses dois jogadores têm que sair do time 4. Não tipo de outro time — do
 * > time 2, por exemplo, que jogaria depois do time 4."*
 * > — testador, `transcricoes/audio-17.40.53.txt`
 *
 * Devolve os candidatos em ordem de prioridade (`priorityOrder`), para que a UI
 * possa pré-marcar e o sorteio desempatar. Vazio quando não há próximo grupo.
 */
export function lendersFor(
  participants: Participant[],
  groupLabel: number
): { fromGroupLabel: number; candidateIds: string[] } | null {
  const queue = teamQueueOrder(participants);
  const index = queue.findIndex((entry) => entry.groupLabel === groupLabel);
  if (index === -1) return null;
  // Circular: depois do último vem o primeiro. É o que faz o buraco girar em
  // vez de parar no fim da fila.
  const next = queue[(index + 1) % queue.length];
  if (!next || next.groupLabel === groupLabel) return null;
  const members = participants.filter((p) => next.memberIds.includes(p.memberId));
  return { fromGroupLabel: next.groupLabel, candidateIds: priorityOrder(members) };
}

/**
 * TF-10 — onde entra quem chegou depois dos times montados.
 *
 * A regra do testador não é de relógio, é de **estado**: o retardatário entra
 * direto no time incompleto, e o corte é *o próximo time já ter sido montado* —
 * um time que já entrou em quadra sai de `teamQueueOrder` sozinho, então o
 * corte se aplica sem nenhum registro extra.
 *
 * O teto de tempo existe só para a pelada que nunca chega a montar o time
 * seguinte: passada a metade da partida em andamento, o chegante não é mais
 * enfiado no time que está prestes a entrar — espera o seguinte.
 *
 * Devolve `null` quando não há nada a sugerir (nenhum grupo, nenhuma vaga).
 * `isNewTeam` marca o caso em que todos os times fecham e o chegante inaugura
 * um grupo novo no fim da fila — que é exatamente como a sobra (`P mod M`)
 * nasce quando a pelada começa.
 */
export function lateArrivalTarget(
  participants: Participant[],
  teamSize: number,
  options: { matchElapsedRatio?: number | null } = {}
): { groupLabel: number; isNewTeam: boolean } | null {
  if (teamSize <= 0) return null;
  const queue = teamQueueOrder(participants);
  const pastHalf = (options.matchElapsedRatio ?? 0) > 0.5;
  const incomplete = queue.filter((entry) => entry.size < teamSize);
  // Passada a metade, o primeiro da fila está prestes a entrar — mexer nele
  // agora é mudar um time já resolvido na cabeça de quem organiza.
  const usable = pastHalf && incomplete.length > 0 && incomplete[0].groupLabel === queue[0]?.groupLabel
    ? incomplete.slice(1)
    : incomplete;
  if (usable.length > 0) return { groupLabel: usable[0].groupLabel, isNewTeam: false };
  const maxLabel = participants.reduce((max, p) => (p.groupLabel != null && p.groupLabel > max ? p.groupLabel : max), 0);
  if (maxLabel === 0) return null;
  return { groupLabel: maxLabel + 1, isNewTeam: true };
}

/**
 * Tamanhos de time que fecham com quem está presente (TF-08).
 *
 * A melhor sobra é a que não existe — resolver a conta antes evita o problema
 * inteiro do empréstimo.
 */
export function teamSizeOptions(presentCount: number, sizes = [3, 4, 5, 6, 7]) {
  return sizes
    .filter((size) => presentCount >= size * 2)
    .map((size) => ({
      size,
      teams: Math.floor(presentCount / size),
      leftover: presentCount % size,
    }));
}

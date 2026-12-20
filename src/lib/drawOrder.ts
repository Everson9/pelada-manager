import type { Participant } from '@/src/state/types';

/**
 * Ordem de entrada no sorteio.
 *
 * Extraído de `AppStateContext` para poder ser testado sem montar provider —
 * é a regra que decide quem joga, e ela precisa de teste, não de leitura.
 *
 * **O princípio: quem esperou mais entra primeiro.** É o mesmo que rege o
 * goleiro que ficou de fora, o time que ficou de fora e o retardatário que não
 * fura quem já estava (ver `.specs/features/times-fechados/spec.md`).
 */

export function shuffled<T>(items: T[]): T[] {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

function chegouTime(p: Participant): number {
  // Reordenação manual (arrastar na lista) vence o timestamp.
  if (p.chegadaOrdem != null) return p.chegadaOrdem;
  const t = p.chegouEm ? Date.parse(p.chegouEm) : NaN;
  return Number.isFinite(t) ? t : Number.MAX_SAFE_INTEGER;
}

/**
 * Devolve os `memberId` na ordem em que devem entrar.
 *
 * Dois blocos, nesta ordem:
 *
 * 1. **Quem ainda não está na fila** (`queuePosition == null`) — quem nunca
 *    entrou em quadra nesta rodada, e quem voltou pro pool por um `UNDO_DRAW`.
 *    Espera desde o começo sem jogar, então vem antes de qualquer um que já
 *    jogou. Entre eles vale a ordem de chegada (ou sorteio, se a pelada
 *    desligou `ordemChegada`), e o boost de mensalista do primeiro sorteio.
 * 2. **A fila**, por `queuePosition` crescente — quem saiu da quadra primeiro
 *    volta primeiro.
 *
 * **`gamesPlayed` não entra nesta conta.** Era a chave de ordenação até
 * 2026-08-21, e por isso o time que ficava ganhando acumulava partidas e, ao
 * perder, só voltava quando todo mundo alcançasse a contagem dele — punido por
 * ter vencido. O número continua sendo contado e exibido; só não decide mais
 * quem entra. Ver `.specs/features/sorteio-fila-real/spec.md`.
 *
 * `useChegada` afeta **apenas o bloco 1**. A fila nunca é embaralhada: ela não
 * é ordem de chegada, é tempo de espera — sortear dentro dela destruiria
 * exatamente a informação que ela existe pra guardar.
 */
export function priorityOrder(
  participants: Participant[],
  boostedMemberIds?: Set<string>,
  useChegada = true
): string[] {
  const semFila = participants.filter((p) => p.queuePosition == null);
  const naFila = participants
    .filter((p) => p.queuePosition != null)
    .sort((a, b) => (a.queuePosition ?? 0) - (b.queuePosition ?? 0));

  const boosted = semFila.filter((p) => boostedMemberIds?.has(p.memberId));
  const rest = semFila.filter((p) => !boostedMemberIds?.has(p.memberId));
  const order = (arr: Participant[]) =>
    useChegada ? [...arr].sort((a, b) => chegouTime(a) - chegouTime(b)) : shuffled(arr);

  return [...order(boosted), ...order(rest), ...naFila].map((p) => p.memberId);
}

/**
 * Distribui os escolhidos entre dois times por classificação (Pro).
 *
 * Roda DEPOIS de `priorityOrder`: decide *como dividir* quem foi escolhido,
 * nunca *quem* é escolhido — **desde que os dois times sejam escalados**. Ver
 * `orderForDraw`, que é quem decide se ela pode rodar.
 */
export function balanceOrder(
  priorityIds: string[],
  ratings: Map<string, number>,
  slotsPerTeam: number,
  teams: number
): string[] {
  if (teams !== 2 || priorityIds.length < slotsPerTeam * teams || ratings.size === 0) return priorityIds;
  const selected = priorityIds.slice(0, slotsPerTeam * teams);
  const rank = new Map(priorityIds.map((id, index) => [id, index]));
  // 3 = meio da escala 1-5 da classificação (member_skill_ratings) — quem não
  // tem nota conta como mediano, sem pesar pra nenhum lado.
  selected.sort((a, b) => (ratings.get(b) ?? 3) - (ratings.get(a) ?? 3) || (rank.get(a)! - rank.get(b)!));
  const sides = [[], []] as string[][];
  const totals = [0, 0];
  for (const id of selected) {
    const side = sides[0].length === slotsPerTeam ? 1 : sides[1].length === slotsPerTeam ? 0 : totals[0] <= totals[1] ? 0 : 1;
    sides[side].push(id);
    totals[side] += ratings.get(id) ?? 3;
  }
  return [...sides[0], ...sides[1], ...priorityIds.slice(selected.length)];
}

/**
 * A ordem final que o sorteio consome — prioridade, e equilíbrio só quando ele
 * pode existir de verdade.
 *
 * **`balanceOrder` só pode rodar quando os DOIS times são montados juntos.**
 * Ela pega os `2 × slotsPerTeam` primeiros da prioridade, reordena por estrela
 * e devolve duas metades de soma parecida. Se só um time vai ser escalado,
 * apenas a primeira metade é consumida — e aí "dividir" deixa de ser dividir e
 * vira **escolher**: quem entra passa a ser quem tem a nota conveniente, não
 * quem esperou mais.
 *
 * Isso aconteceu em campo. Aposentados FC, 22/08/2026, 26 presentes: o previsor
 * mostrava `Túlio, Guga, Adson87, Dogao, Douglas` e o sorteio escalava
 * `Dogao, Thiago Leal, Douglas, Rodrigo, Guga`. Três jogadores que nunca tinham
 * entrado em quadra terminaram a rodada com zero partidas, enquanto quem já
 * tinha jogado voltou. O organizador desistiu do sorteio e montou os times na
 * mão pelo resto do dia.
 *
 * Com um time já em quadra o número de vagas é fixo e a prioridade determina o
 * conjunto — não sobra liberdade nenhuma para equilibrar. Não há o que perder
 * aqui: só há o que parar de estragar.
 *
 * Ver `.specs/features/sorteio-espera-preservada/spec.md` (SEP-01), que revoga
 * o SRT-04 de `sorteio-fila-real`.
 */
export function orderForDraw(
  eligible: Participant[],
  options: {
    ratings: Map<string, number>;
    slotsPerTeam: number;
    /** Os dois times estão vazios — só aí o equilíbrio é equilíbrio. */
    balanceable: boolean;
    boostedMemberIds?: Set<string>;
    useChegada?: boolean;
  }
): string[] {
  const priority = priorityOrder(eligible, options.boostedMemberIds, options.useChegada ?? true);
  if (!options.balanceable) return priority;
  return balanceOrder(priority, options.ratings, options.slotsPerTeam, 2);
}

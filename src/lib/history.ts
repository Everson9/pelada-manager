import type { HistoryParticipant, VetoCount, VoteAverage } from '@/src/state/types';

/** A player needs at least this many votes to be eligible for a headline title. */
export const MIN_VOTES_FOR_TITLE = 3;

/** Peso do veto na pontuação do "Pereba" (2026-08-17, decisão do dono: "tem
 *  pro o veto pesa mais, seria uma soma dos dois" — mas sem desbalancear
 *  muito, por isso um peso inteiro pequeno, não multiplicador grande). */
const PEREBA_VETO_WEIGHT = 2;

export interface HistoryTitles {
  /** Melhor da VOTAÇÃO. */
  melhorVotado: HistoryParticipant | null;
  /** Pior da VOTAÇÃO: nota baixa somada ao veto, e nada mais.
   *
   *  Até 07/09/2026 o Pereba também carregava o desempenho de campo, e o
   *  "Bagre" era um segundo pior só de nota — dois títulos ruins do mesmo
   *  lado, um deles contaminado pelo outro lado. Decisão do dono nesta data:
   *  **um título ruim por lado**. O Pereba é o da resenha (nota + veto) e o
   *  "Bola Murcha" é o do jogo (menor pontuação), em `computeStatTitles`.
   *
   *  Precisa ter recebido pelo menos 1 voto pra entrar na conta — veto
   *  sozinho, sem ninguém ter avaliado por estrela, não é suficiente
   *  (2026-08-17: veto é recurso Pro e nem toda pelada tem quem vete). */
  pereba: HistoryParticipant | null;
}

/**
 * Picks the highest- and lowest-rated eligible players for a history entry,
 * plus the overall worst ("Pereba"). Ties break by memberId for a stable
 * result.
 */
export function computeTitles(
  participants: HistoryParticipant[],
  averages: VoteAverage[],
  vetoCounts: VetoCount[] = []
): HistoryTitles {
  const avgByMember = new Map(averages.map((a) => [a.rateeMemberId, a]));
  const eligible = participants
    .map((participant) => ({ participant, average: avgByMember.get(participant.memberId) }))
    .filter(
      (entry): entry is { participant: HistoryParticipant; average: VoteAverage } =>
        !!entry.average && entry.average.voteCount >= MIN_VOTES_FOR_TITLE
    );

  let melhorVotado: HistoryParticipant | null = null;
  if (eligible.length > 0) {
    // Empate desempata por NOME, igual à lista do Resumo. Era `memberId`, que
    // é um uuid: estável, mas invisível. Numa rodada em que todo mundo empatou
    // na média, a lista mostrava um primeiro colocado e a estrela de MVP caía
    // em outro, quatro posições abaixo — dois desempates diferentes para a
    // mesma pergunta. Pego em campo em 27/08, e a leitura do dono foi a certa:
    // se ele é o MVP, ele é o primeiro da lista.
    const byBestFirst = [...eligible].sort((a, b) => {
      if (b.average.avgStars !== a.average.avgStars) return b.average.avgStars - a.average.avgStars;
      return a.participant.name.localeCompare(b.participant.name);
    });
    melhorVotado = byBestFirst[0].participant;
  }

  const vetoByMember = new Map(vetoCounts.map((v) => [v.rateeMemberId, v.vetoCount]));
  // Pereba usa um piso bem mais baixo que melhorVotado/bagre (basta 1 voto,
  // não MIN_VOTES_FOR_TITLE) — é uma nota de "o quanto foi mal", não um
  // ranking de confiança estatística.
  const perebaEligible = participants
    .map((participant) => ({ participant, average: avgByMember.get(participant.memberId) }))
    .filter(
      (entry): entry is { participant: HistoryParticipant; average: VoteAverage } =>
        !!entry.average && entry.average.voteCount >= 1
    );

  let pereba: HistoryParticipant | null = null;
  if (perebaEligible.length > 0) {
    // Só o que veio da resenha: quão longe da nota máxima, mais o veto. O que
    // aconteceu em campo não entra aqui — tem título próprio do outro lado.
    const scored = perebaEligible.map((entry) => {
      const starsBadness = Math.max(0, 5 - entry.average.avgStars);
      const vetoCount = vetoByMember.get(entry.participant.memberId) ?? 0;
      return { participant: entry.participant, score: starsBadness + vetoCount * PEREBA_VETO_WEIGHT };
    });
    scored.sort((a, b) => b.score - a.score || a.participant.name.localeCompare(b.participant.name));
    // Ninguém é "o pior" quando todo mundo empatou: com nota igual e veto
    // igual para todos, o desempate por nome faria o último do alfabeto levar
    // o título sem ter feito nada pior que os outros (mesma armadilha que o
    // Bagre pagou em 27/08).
    const piorScore = scored[0].score;
    const melhorScore = scored[scored.length - 1].score;
    const empateGeral = scored.length > 1 && piorScore === melhorScore;
    // Com UMA pessoa avaliada não existe "pior": não há com quem comparar, e
    // pior ainda, ela apareceria coroada e enterrada lado a lado no mesmo
    // cartão. Mesma razão pela qual quem é MVP nunca é Pereba na mesma rodada
    // — acontece quando pouca gente votou, porque o MVP precisa de 3 votos e o
    // Pereba de 1.
    pereba = scored.length < 2 || empateGeral ? null : scored[0].participant;
    if (pereba && melhorVotado && pereba.memberId === melhorVotado.memberId) pereba = null;
  }

  return { melhorVotado, pereba };
}

/** Tribunal da Pelada score: standard soccer-league points (vitória=3,
 *  empate=1, derrota=0) for that one round's win/draw/loss, plus individual
 *  stat points (gol=2, assistência/desarme/defesa difícil=1 cada) — user's
 *  call: a goal should weigh more than the other actions, not the same. Not
 *  a cumulative all-time score, this pelada's Tribunal is scoped to the
 *  round it belongs to. */
export function computeTribunalScore(
  p: Pick<
    HistoryParticipant,
    'vitoriasDia' | 'empatesDia' | 'golsDia' | 'assistenciasDia' | 'desarmesDia' | 'defesasDificeisDia'
  >
): number {
  return (
    (p.vitoriasDia ?? 0) * 3 +
    (p.empatesDia ?? 0) * 1 +
    (p.golsDia ?? 0) * 2 +
    (p.assistenciasDia ?? 0) * 1 +
    (p.desarmesDia ?? 0) * 1 +
    (p.defesasDificeisDia ?? 0) * 1
  );
}

/* -------------------------------------------------------------------------
 * Estatísticas — o outro lado da rodada
 *
 * O Tribunal tem DUAS pontuações que não se conversam, e é de propósito
 * (pedido do dono, 07/09/2026): a **nota da votação** diz o que a galera
 * achou, e os **pontos de estatística** dizem o que foi marcado em campo.
 * Alguém pode liderar os pontos sem ser o mais votado, e vice-versa.
 *
 * Este bloco existia solto dentro de `MercadoVencedoresScreenContent`, onde
 * não dava para testar e ninguém mais podia reusar. A regra de cada título é
 * a mesma de antes — só mudou de casa.
 * ---------------------------------------------------------------------- */

/** Um título de estatística: quem levou e o número que o levou lá. */
export interface StatTitle {
  participant: HistoryParticipant;
  count: number;
}

export interface HistoryStatTitles {
  /** Quem somou mais pontos na rodada (`computeTribunalScore`). */
  campeao: StatTitle | null;
  /** "Bola Murcha" — o último em pontos. Só existe se estiver ABAIXO do
   *  primeiro: numa rodada em que todo mundo empatou, ninguém é o pior. É o
   *  título ruim do lado das ESTATÍSTICAS, irmão do Pereba (07/09/2026). */
  bolaMurcha: StatTitle | null;
  artilheiro: StatTitle | null;
  /** Assistências. */
  garcom: StatTitle | null;
  /** "Xerife" — quem mais desarma é o xerife da zaga (apelido do dono, 17/08). */
  xerife: StatTitle | null;
  /** "Paredão" — defesa difícil vale 2x na hora de ESCOLHER quem leva, mas o
   *  número mostrado é o total de defesas, que é o que o goleiro sentiu ter
   *  feito (17/08). */
  paredao: StatTitle | null;
  /** "Bruxo" — quem mais driblou. */
  bruxo: StatTitle | null;
}

/** Maior `valor`, empate desempatado por nome — igual ao resto do Tribunal,
 *  onde o desempate por uuid já produziu MVP e primeiro-da-lista diferentes
 *  para a mesma pergunta (27/08). Devolve null quando ninguém pontuou. */
function melhorPor(
  participants: HistoryParticipant[],
  valor: (p: HistoryParticipant) => number,
  mostrar: (p: HistoryParticipant) => number = valor
): StatTitle | null {
  const ordenado = [...participants].sort(
    (a, b) => valor(b) - valor(a) || a.name.localeCompare(b.name)
  );
  const primeiro = ordenado[0];
  if (!primeiro || valor(primeiro) <= 0) return null;
  return { participant: primeiro, count: mostrar(primeiro) };
}

const paredaoScore = (p: HistoryParticipant) => (p.defesasDia ?? 0) + p.defesasDificeisDia * 2;
const defesasTotais = (p: HistoryParticipant) => (p.defesasDia ?? 0) + p.defesasDificeisDia;

export function computeStatTitles(participants: HistoryParticipant[]): HistoryStatTitles {
  const porPontos = [...participants].sort(
    (a, b) => computeTribunalScore(b) - computeTribunalScore(a) || a.name.localeCompare(b.name)
  );
  const primeiro = porPontos[0];
  const ultimo = porPontos[porPontos.length - 1];
  const campeao =
    primeiro && computeTribunalScore(primeiro) > 0
      ? { participant: primeiro, count: computeTribunalScore(primeiro) }
      : null;
  const bolaMurcha =
    porPontos.length > 1 && primeiro && ultimo && computeTribunalScore(ultimo) < computeTribunalScore(primeiro)
      ? { participant: ultimo, count: computeTribunalScore(ultimo) }
      : null;

  return {
    campeao,
    bolaMurcha,
    artilheiro: melhorPor(participants, (p) => p.golsDia ?? 0),
    garcom: melhorPor(participants, (p) => p.assistenciasDia ?? 0),
    xerife: melhorPor(participants, (p) => p.desarmesDia ?? 0),
    paredao: melhorPor(participants, paredaoScore, defesasTotais),
    bruxo: melhorPor(participants, (p) => p.driblesDia ?? 0),
  };
}

/** Verdadeiro quando a rodada não rendeu NENHUM título de estatística — a tela
 *  usa isso para dizer o porquê em vez de mostrar um cartão vazio. */
export function semEstatisticas(titles: HistoryStatTitles): boolean {
  return (
    !titles.campeao && !titles.artilheiro && !titles.garcom && !titles.xerife && !titles.paredao && !titles.bruxo
  );
}

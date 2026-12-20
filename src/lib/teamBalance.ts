/**
 * Quão parelhos estão os dois times, em estrelas.
 *
 * **O app informa, o organizador decide.** Desde `sorteio-espera-preservada`
 * (SEP-01) o equilíbrio por classificação só atua no primeiro sorteio do dia,
 * onde ele escolhe de que lado cada um fica sem mexer em quem joga. A partir do
 * segundo sorteio o app não tem como equilibrar sem furar a fila — então ele
 * para de tentar e mostra o quadro, para quem está olhando os dois times decidir
 * se troca alguém. Quem decide sabe coisas que a nota não sabe: quem está
 * voltando de lesão, quem joga melhor com quem.
 *
 * Ver `.specs/features/equilibrio-visivel/spec.md`.
 */

/** Nota de quem nunca foi classificado, igual a `balanceOrder`. */
const NOTA_PADRAO = 3;

/** Abaixo disto os times são parelhos o suficiente pra ninguém reclamar. */
const LIMITE_EQUILIBRADO = 0.35;
/** Daqui pra cima a diferença é grande o bastante pra estragar o jogo. */
const LIMITE_LEVE = 0.85;

/**
 * Fração dos jogadores em quadra que precisa ter nota pra existir veredito.
 *
 * Com pouca gente classificada, quase todo mundo entra como `NOTA_PADRAO` e as
 * médias colam uma na outra — o rótulo sairia "Equilibrado", em verde, sobre
 * times que ninguém conferiu. A contagem de "sem nota" aparece na tela, mas cor
 * fala mais alto que texto, e um verde falso é pior que nenhum verde.
 *
 * Acima do limite as médias voltam a significar alguma coisa, e o veredito sai
 * com a ressalva do lado.
 */
const MINIMO_CLASSIFICADO = 0.5;

export type BalanceLevel = 'equilibrado' | 'leve' | 'desbalanceado';

export type TeamBalance = {
  averageA: number;
  averageB: number;
  /** Diferença absoluta entre as médias. */
  difference: number;
  /**
   * `null` quando os times têm tamanhos diferentes — comparar 5 contra 2 não
   * diz nada sobre equilíbrio, então a média aparece e o veredito não.
   */
  level: BalanceLevel | null;
  /** Quem está na frente, ou `null` num empate exato (ou sem veredito). */
  favors: 'A' | 'B' | null;
  /** Quantos dos jogadores em quadra não têm nota nenhuma. */
  unrated: number;
};

function media(memberIds: string[], ratings: Map<string, number>): number {
  if (memberIds.length === 0) return 0;
  const soma = memberIds.reduce((total, id) => total + (ratings.get(id) ?? NOTA_PADRAO), 0);
  return soma / memberIds.length;
}

export function levelFor(difference: number): BalanceLevel {
  if (difference < LIMITE_EQUILIBRADO) return 'equilibrado';
  if (difference < LIMITE_LEVE) return 'leve';
  return 'desbalanceado';
}

/**
 * Devolve `null` quando **ninguém** dos dois times tem nota.
 *
 * O `?? 3` é uma escolha razoável pra distribuir e péssima pra afirmar: um time
 * de desconhecidos não é equilibrado, é desconhecido. Dizer "Equilibrado" ali
 * seria inventar um dado que não existe — e o organizador precisa enxergar a
 * diferença entre "conferi e está parelho" e "não faço ideia".
 *
 * A diferença é entre MÉDIAS, não entre somas: trocar um 5★ por um 3★ pesa muito
 * mais num 3x3 do que num 7x7, e a média captura isso sozinha.
 */
export function teamBalance(
  teamAMemberIds: string[],
  teamBMemberIds: string[],
  ratings: Map<string, number>
): TeamBalance | null {
  // Um lado vazio não é comparação: logo depois de uma partida o time que
  // venceu fica sozinho em quadra, e `media([])` devolve 0 — o card estampava
  // "3,6 ★ vs 0,0 ★" contra ninguém.
  if (teamAMemberIds.length === 0 || teamBMemberIds.length === 0) return null;

  const todos = [...teamAMemberIds, ...teamBMemberIds];
  const comNota = todos.filter((id) => ratings.has(id)).length;
  // Abaixo do piso a barra não aparece — nem com as médias cruas. Quase todo
  // mundo entraria como `NOTA_PADRAO` e o número seria invenção com cara de
  // medida. Isso também cobre quem simplesmente não tem permissão de ler as
  // notas dos outros: em vez de uma barra degenerada, nada.
  if (comNota / todos.length <= MINIMO_CLASSIFICADO) return null;

  const averageA = media(teamAMemberIds, ratings);
  const averageB = media(teamBMemberIds, ratings);
  const difference = Math.abs(averageA - averageB);
  // Times de tamanhos diferentes não vereditam: comparar 5 contra 2 não diz
  // nada sobre equilíbrio. As médias continuam à mostra — some o rótulo e a
  // cor, que são o que afirma.
  const comparavel = teamAMemberIds.length === teamBMemberIds.length;

  return {
    averageA,
    averageB,
    difference,
    level: comparavel ? levelFor(difference) : null,
    favors: !comparavel || averageA === averageB ? null : averageA > averageB ? 'A' : 'B',
    unrated: todos.length - comNota,
  };
}

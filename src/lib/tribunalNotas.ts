/** O mínimo que o Tribunal precisa saber sobre um participante da rodada. */
export interface ParticipanteAvaliavel {
  gamesPlayed?: number;
}

/**
 * Quem pode RECEBER nota numa rodada.
 *
 * O histórico da rodada guarda todo mundo que fez check-in (`presente = true`),
 * não só quem entrou em quadra. Isso é proposital para o VOTO: quem chegou,
 * esperou a noite toda e nunca foi chamado assistiu aos jogos e tem opinião.
 * Mas ele aparecia também na lista de quem leva nota — e aí a pelada dava
 * estrelas a alguém por uma partida que ninguém viu ele jogar (decisão do dono,
 * 2026-08-27).
 *
 * A ressalva que evita reescrever o passado: rodada antiga, arquivada antes de
 * `games_played` ser gravado, chega aqui com zero para TODO mundo. Filtrar ali
 * esvaziaria a lista inteira e faria uma rodada de verdade parecer uma rodada
 * em que ninguém jogou. Por isso o filtro só vale quando a rodada tem registro
 * de partidas — ou seja, quando pelo menos uma pessoa jogou alguma.
 */
export function quemPodeReceberNota<T extends ParticipanteAvaliavel>(participantes: T[]): T[] {
  const temRegistroDePartidas = participantes.some((p) => (p.gamesPlayed ?? 0) > 0);
  if (!temRegistroDePartidas) return participantes;
  return participantes.filter((p) => (p.gamesPlayed ?? 0) > 0);
}

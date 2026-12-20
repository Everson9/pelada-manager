// Bastão do comando — o lado do cliente é só reconhecer a recusa.
//
// A guarda inteira mora no banco (migration 20260828040000): gatilho nas
// escritas do dia de jogo, recusa com nome e hora, RPC `assumir_comando`.
// Aqui a única responsabilidade é distinguir "outro diretor está no comando"
// de qualquer outro erro de escrita, porque essa recusa tem um caminho de
// saída (Assumir) que as outras não têm.
//
// A detecção é pela frase que o PRÓPRIO servidor monta (`recusa_do_bastao`):
// "«Nome» assumiu o comando às HH:MM. Toque em Assumir para voltar."
// Se a frase mudar lá, muda aqui — os dois nasceram na mesma migration.

export function ehRecusaDoBastao(erro: string | null | undefined): boolean {
  return !!erro && /assumiu o comando às \d{2}:\d{2}/.test(erro);
}

/** Só a frase da recusa, sem o embrulho que cada caminho de erro acrescenta
 *  ("Não foi salvo ...", código do Postgres, etc). */
export function fraseDaRecusa(erro: string): string {
  const m = erro.match(/[^.]*assumiu o comando às \d{2}:\d{2}\./);
  return m ? m[0].trim() : erro;
}

/** Quantas trocas de mão numa mesma rodada caracterizam revezamento. Uma
 *  troca só é o caso normal (o celular do gerente descarregou); a partir da
 *  terceira são duas pessoas de fato se revezando — o retrato exato de quem
 *  o "Comando em dupla" serve. */
export const TROCAS_QUE_VIRAM_REVEZAMENTO = 3;

/**
 * Oferta nº 2 do Comando em dupla (spec `bastao-do-comando`, "Os dois pontos
 * de oferta"): o resumo de fim de rodada menciona UMA vez, e só quando o
 * bastão trocou de mão 3+ vezes.
 *
 * A decisão mora aqui, e não na tela, pelo mesmo motivo da oferta nº 1: são
 * três condições que erram calado se cada tela reescrever. `podeGerenciar`
 * é AD-002 — limitação de gestão é assunto de quem gerencia, e membro comum
 * não vê nada disso. `peladaEhPro` parece redundante (o contador só cresce em
 * pelada free, o gatilho não roda no Pro) mas não é: uma pelada que assinou
 * DEPOIS da rodada carrega o contador antigo, e oferecer Pro a quem já paga é
 * o pior jeito de gastar o único momento em que a oferta é informação.
 *
 * `resumoDaUltimaRodada` é o que impede a oferta de virar o banner permanente
 * que a spec proíbe: a tela "Vencedores do Dia" é a mesma para o fim da
 * rodada e para qualquer rodada aberta pelo Histórico. Sem essa condição, uma
 * rodada de dois meses atrás continuaria oferecendo Pro toda vez que alguém
 * abrisse — a oferta tem que morrer com o momento que a justifica.
 *
 * Devolve a frase pronta ou null — a tela só renderiza o que vier.
 */
export function ofertaDeComandoEmDupla({
  trocas,
  podeGerenciar,
  peladaEhPro,
  resumoDaUltimaRodada,
}: {
  trocas: number | undefined;
  podeGerenciar: boolean;
  peladaEhPro: boolean;
  resumoDaUltimaRodada: boolean;
}): string | null {
  if (!podeGerenciar || peladaEhPro || !resumoDaUltimaRodada) return null;
  if (!trocas || trocas < TROCAS_QUE_VIRAM_REVEZAMENTO) return null;
  // "nesta rodada", não "hoje": a última rodada encerrada pode ser de semanas
  // atrás, e o texto da spec supunha uma tela que só existia no dia do jogo.
  return `O comando trocou de mão ${trocas} vezes nesta rodada. No Pro, vocês gerenciam juntos.`;
}

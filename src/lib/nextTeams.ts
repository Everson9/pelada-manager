import type { Participant } from '@/src/state/types';
import { priorityOrder } from '@/src/lib/drawOrder';

/**
 * A fila de próximos times (PTE-01).
 *
 * Antes desta lib a tela previa UM time e só. Aqui a mesma ordem de prioridade
 * que o sorteio usa é fatiada em blocos de `teamSize`, do primeiro a entrar até
 * onde houver gente esperando.
 *
 * **O override é parcial, não um retrato.** Um arranjo salvo é reconciliado
 * contra quem está livre AGORA: quem entrou em quadra, saiu da rotação ou
 * desmarcou a presença some da fila sozinho. Guardar o arranjo fechado faria a
 * fila envelhecer — o organizador montaria o time às 20h e às 21h ela ainda
 * estaria escalando gente que foi embora.
 *
 * **Vaga vazia é vaga vazia.** Um time editado à mão NÃO é completado pelo
 * motor: se o organizador tirou alguém, a vaga fica aberta esperando a escolha
 * dele (PTE-02/PTE-05). Recompletar automaticamente tornaria "remover" uma
 * ação sem efeito — sai um, entra outro no mesmo toque.
 *
 * **A vaga do gol é resolvida antes de fatiar**, igualzinho ao sorteio
 * (GSF-03, `DRAW_TEAMS`). Sem isto a previsão fatiava a prioridade crua e dois
 * goleiros seguidos na fila caíam no mesmo bloco, deixando o bloco seguinte
 * sem ninguém pro gol com goleiro ainda disponível — o defeito que o campo
 * cobrou do sorteio em 26/08, vivo aqui porque a regra foi reescrita só de um
 * lado. Vale apenas para os blocos SUGERIDOS: time montado à mão é intenção do
 * organizador e não recebe goleiro que ele não pôs.
 */
export type NextTeamSlot = string | null;

export function buildNextTeams(options: {
  /** Presentes, sem time, dentro da rotação. Quem está em quadra não é fila. */
  waiting: Participant[];
  teamSize: number;
  /** O que a diretoria montou à mão. null/ausente = fila 100% do motor. */
  override?: string[][] | null;
  useChegada?: boolean;
  /** Quem é goleiro. Ausente = previsão sem regra de gol (o comportamento
   *  antigo), usado por quem só quer a ordem de prioridade fatiada. */
  goalkeeperMemberIds?: Set<string>;
  /** Teto de times exibidos, para a fila não virar uma lista infinita. */
  maxTeams?: number;
}): NextTeamSlot[][] {
  const {
    waiting,
    teamSize,
    override,
    useChegada = true,
    goalkeeperMemberIds,
    maxTeams = 6,
  } = options;
  if (teamSize <= 0 || waiting.length === 0) return [];

  const livres = new Set(waiting.map((p) => p.memberId));
  const ordem = priorityOrder(waiting, undefined, useChegada);

  // Quem o override já reservou não pode ser sugerido de novo noutro time — a
  // mesma pessoa em duas vagas é o defeito mais fácil de introduzir aqui.
  const reservados = new Set<string>();
  const editados: NextTeamSlot[][] = [];
  for (const time of override ?? []) {
    const slots: NextTeamSlot[] = [];
    for (const id of time.slice(0, teamSize)) {
      if (!livres.has(id) || reservados.has(id)) continue;
      reservados.add(id);
      slots.push(id);
    }
    // O time editado conserva o tamanho: o que falta aparece como vaga aberta.
    while (slots.length < teamSize) slots.push(null);
    editados.push(slots);
  }

  // O resto da fila é sugestão do motor, na ordem de prioridade, pulando quem
  // já está reservado acima.
  const sobrando = ordem.filter((id) => !reservados.has(id));
  const sugeridos: NextTeamSlot[][] = [];

  // Goleiro e linha viram duas filas. A de goleiros alimenta a vaga do gol de
  // cada time, na ordem de prioridade; a de linha preenche o resto. É a mesma
  // separação que o `DRAW_TEAMS` faz ao reservar a vaga do gol antes de fatiar
  // (GSF-03) — aqui ela só se repete time após time.
  const goleirosLivres = sobrando.filter((id) => goalkeeperMemberIds?.has(id));
  const linha = sobrando.filter((id) => !goalkeeperMemberIds?.has(id));

  while (sugeridos.length < maxTeams) {
    const goleiro = goleirosLivres.shift();
    if (goleiro == null && linha.length === 0) break;

    const bloco: NextTeamSlot[] = [];
    // A vaga do gol é do goleiro: ou o de maior prioridade a toma agora, ou
    // ela fica ABERTA. O que ela NUNCA vira é vaga de linha.
    //
    // Mudou em 2026-08-29, por decisão do dono: antes, numa pelada sem nenhum
    // goleiro girando, a vaga era entregue a um jogador de linha — o app
    // escolhia alguém e o carimbava de goleiro. Em campo isso é pior que a
    // vaga aberta: o time descobre no meio do jogo que "o goleiro" era um cara
    // que ninguém combinou. Vaga aberta é informação; goleiro fantasiado é
    // mentira. Quem preenche a vaga é gente, pelo modal dos times.
    //
    // Pelada sem goleiro nenhum (modo desligado, ou ninguém marcado) não tem
    // vaga de gol para guardar — o conjunto vem vazio e o bloco é todo de
    // linha, como sempre foi.
    if (goleiro != null) bloco.push(goleiro);
    else if (goalkeeperMemberIds && goalkeeperMemberIds.size > 0) bloco.push(null);

    while (bloco.length < teamSize && linha.length > 0) bloco.push(linha.shift()!);
    // Acabou a linha: aí o goleiro seguinte vale como jogador comum, porque
    // segurar lugar sem ninguém para ocupá-lo não serve a ninguém.
    while (bloco.length < teamSize && goleirosLivres.length > 0) bloco.push(goleirosLivres.shift()!);
    while (bloco.length < teamSize) bloco.push(null);

    if (!bloco.some((id) => id != null)) break;
    sugeridos.push(bloco);
  }

  return [...editados, ...sugeridos]
    .filter((time) => time.some((id) => id != null))
    .slice(0, maxTeams);
}

/**
 * Aplica uma troca entre duas posições da fila (PTE-03).
 *
 * Aceita `null` de um dos lados — é assim que "mover para uma vaga vazia"
 * funciona, sem precisar de uma segunda operação só pra isso.
 *
 * Devolve o arranjo em formato de override (`string[][]`, sem os nulos), que é
 * o que vai para o banco.
 */
export function swapInNextTeams(
  teams: NextTeamSlot[][],
  a: { team: number; slot: number },
  b: { team: number; slot: number }
): string[][] {
  const copia = teams.map((t) => [...t]);
  if (!copia[a.team] || !copia[b.team]) return toOverride(teams);
  const valorA = copia[a.team][a.slot] ?? null;
  const valorB = copia[b.team][b.slot] ?? null;
  copia[a.team][a.slot] = valorB;
  copia[b.team][b.slot] = valorA;
  return toOverride(copia);
}

/** Põe alguém numa vaga. Se a pessoa já estiver na fila, ela MUDA de lugar em
 *  vez de aparecer duas vezes (PTE-02). */
export function placeInNextTeams(
  teams: NextTeamSlot[][],
  memberId: string,
  at: { team: number; slot: number }
): string[][] {
  const copia = teams.map((t) => [...t]);
  if (!copia[at.team]) return toOverride(teams);
  for (const time of copia) {
    const i = time.indexOf(memberId);
    if (i !== -1) time[i] = null;
  }
  copia[at.team][at.slot] = memberId;
  return toOverride(copia);
}

/**
 * Move VÁRIAS pessoas para um time da fila de uma vez.
 *
 * Existe porque montar time de um em um custava minutos em quadra: o dono
 * relatou tocar numa vaga, procurar o nome, trocar, voltar, tocar na próxima —
 * cinco vezes para arrumar um time que ele já sabia de cabeça.
 *
 * Regra, e ela é a mesma que a barra da tela anuncia antes de agir: os marcados
 * entram; quem já estava no time e não foi marcado só sai se faltar lugar, do
 * fim da lista para o começo. Marcado a mais que o tamanho do time é
 * descartado — o time não incha.
 */
export function moveManyToTeam(
  teams: NextTeamSlot[][],
  memberIds: string[],
  teamIndex: number,
  teamSize: number
): string[][] {
  const marcados = [...new Set(memberIds)].slice(0, teamSize);
  const copia = teams.map((t) => [...t]);
  if (!copia[teamIndex] || marcados.length === 0) return toOverride(teams);
  const doLote = new Set(marcados);
  // Sai de onde estiver — inclusive do próprio time de destino, para não
  // aparecer duas vezes quando alguém marcado já estava lá (PTE-02).
  for (const time of copia) {
    for (let i = 0; i < time.length; i += 1) {
      const id = time[i];
      if (id != null && doLote.has(id)) time[i] = null;
    }
  }
  const sobreviventes = copia[teamIndex].filter((id): id is string => id != null);
  const cabem = Math.max(0, teamSize - marcados.length);
  const novo = [...sobreviventes.slice(0, cabem), ...marcados];
  copia[teamIndex] = [...novo, ...Array(Math.max(0, teamSize - novo.length)).fill(null)];
  return toOverride(copia);
}

/** Quantos do time de destino voltam para a lista se este lote entrar — é o
 *  número que a tela mostra ANTES de mover, para o efeito colateral não ser
 *  surpresa. */
export function quantosSaemDoTime(
  teams: NextTeamSlot[][],
  memberIds: string[],
  teamIndex: number,
  teamSize: number
): number {
  const doLote = new Set(memberIds);
  const atuais = (teams[teamIndex] ?? []).filter((id): id is string => id != null && !doLote.has(id));
  const cabem = Math.max(0, teamSize - new Set(memberIds).size);
  return Math.max(0, atuais.length - cabem);
}

/**
 * Troca dois grupos de pessoas de lugar, em par: o primeiro de um lado com o
 * primeiro do outro, e assim por diante.
 *
 * Quem está na lista de disponíveis (fora da fila) também participa: entrar
 * significa tomar o lugar do par, e o par vai para a lista.
 */
export function swapManyBetweenTeams(
  teams: NextTeamSlot[][],
  grupoA: string[],
  grupoB: string[]
): string[][] {
  const copia = teams.map((t) => [...t]);
  const posicaoDe = (memberId: string) => {
    for (let t = 0; t < copia.length; t += 1) {
      const slot = copia[t].indexOf(memberId);
      if (slot !== -1) return { team: t, slot };
    }
    return null;
  };
  const pares = Math.min(grupoA.length, grupoB.length);
  for (let i = 0; i < pares; i += 1) {
    const a = grupoA[i];
    const b = grupoB[i];
    const posA = posicaoDe(a);
    const posB = posicaoDe(b);
    if (posA && posB) {
      copia[posA.team][posA.slot] = b;
      copia[posB.team][posB.slot] = a;
    } else if (posA && !posB) {
      // B estava na lista: toma o lugar de A, e A vai para a lista.
      copia[posA.team][posA.slot] = b;
    } else if (!posA && posB) {
      copia[posB.team][posB.slot] = a;
    }
    // Os dois fora da fila: não há lugar nenhum a trocar.
  }
  return toOverride(copia);
}

/** Tira alguém da fila. Ele volta a esperar — sem tocar em `queuePosition`,
 *  que é o requisito PTE-06: a fila de times é intenção sobre o futuro, o
 *  tempo de espera é fato sobre o passado. */
export function removeFromNextTeams(teams: NextTeamSlot[][], memberId: string): string[][] {
  return toOverride(teams.map((time) => time.map((id) => (id === memberId ? null : id))));
}

/** Descarta os nulos de cauda e os times que ficaram vazios — o banco guarda
 *  intenção, não buraco. */
export function toOverride(teams: NextTeamSlot[][]): string[][] {
  return teams
    .map((time) => time.filter((id): id is string => id != null))
    .filter((time) => time.length > 0);
}

/**
 * Fecha as vagas abertas de um time da fila com quem está livre AGORA.
 *
 * A fila é montada com a bola rolando, e nesse instante os goleiros que estão
 * jogando não existem para ela — por isso um time chega ao apito com a vaga do
 * gol em aberto. É na hora de pôr em quadra que ela se resolve: o apito acabou
 * de soltar o time que perdeu, goleiro incluído.
 *
 * A vaga do gol é do goleiro; as de linha preferem jogador de linha. As mesmas
 * duas regras do sorteio (GSF-03), aplicadas ao pool do momento.
 *
 * `disponiveis` já vem na ordem de prioridade — quem esperou mais primeiro.
 */
export function completeNextTeam(
  bloco: NextTeamSlot[],
  disponiveis: string[],
  goalkeeperMemberIds?: Set<string>
): string[] {
  const pool = [...disponiveis];
  const escalados = bloco.filter((id): id is string => id != null);
  let precisaGoleiro = !escalados.some((id) => goalkeeperMemberIds?.has(id));

  const completo: string[] = [];
  for (const slot of bloco) {
    if (slot != null) {
      completo.push(slot);
      continue;
    }
    if (pool.length === 0) continue; // vaga sem ninguém para ocupá-la
    if (precisaGoleiro) {
      // A VAGA DO GOL só se fecha com goleiro de verdade (decisão do dono,
      // 29/08). Sem goleiro livre ela vai pra quadra ABERTA, e é lá que o
      // organizador escolhe quem vai pro gol — antes daqui, esta linha
      // entregava a vaga a um jogador de linha no último passo, desfazendo em
      // silêncio a regra que a fila tinha respeitado o caminho todo.
      const comGoleiro = pool.findIndex((id) => goalkeeperMemberIds?.has(id));
      // Só UMA vaga é a do gol. Sem goleiro livre ela fica aberta e as demais
      // seguem para a linha — antes, `precisaGoleiro` ficava de pé e cada
      // vaga seguinte era pulada também: bloco `[null,'l3',null,null]` com
      // três de linha esperando entrava em quadra com um jogador só.
      precisaGoleiro = false;
      if (comGoleiro === -1) continue;
      completo.push(pool.splice(comGoleiro, 1)[0]);
      continue;
    }
    const indice = pool.findIndex((id) => !goalkeeperMemberIds?.has(id));
    completo.push(pool.splice(indice === -1 ? 0 : indice, 1)[0]);
  }
  return completo;
}

/**
 * Poda a fila montada à mão quando alguém dela entra em quadra.
 *
 * A regra anterior descartava a fila INTEIRA (PTE-05), e por um motivo real:
 * escalando metade de cada time, o que sobrava não era a intenção do
 * organizador encolhida, era destroço — o dono viu três times de uma pessoa
 * só. Mas jogar fora a fila inteira também perdia os times 2 e 3, que ninguém
 * tinha tocado e continuavam valendo exatamente como ele os montou.
 *
 * A poda separa os dois casos: o time que perdeu alguém é desfeito (quem ficou
 * volta para a fila comum, onde o motor sabe ordená-lo), e o time intacto
 * continua de pé. Fila vazia depois da poda vira `null` — sem fila é diferente
 * de fila com zero times, e é `null` que o resto do código entende.
 */
export function podarFilaMontada(
  fila: string[][] | null | undefined,
  escalados: ReadonlySet<string>
): string[][] | null {
  if (!fila) return null;
  const sobrando = fila.filter((time) => !time.some((id) => escalados.has(id)));
  return sobrando.length > 0 ? sobrando : null;
}

/**
 * Times trancados (PTE-07).
 *
 * O dono monta o próximo time à mão e não quer que nada mais mexe nele — nem
 * ele por engano, no meio de um lote, nem o "voltar pra sugestão". Trancar é
 * isso: o bloco vira intenção fechada até alguém destrancar.
 *
 * **A tranca é guardada pelo CONTEÚDO, não pelo índice.** A fila reordena
 * sozinha o tempo todo: um bloco é consumido ao entrar em quadra, outro some
 * quando todo mundo dele desmarca a presença, e `toOverride` descarta os
 * vazios. Índice guardado apontaria para o time errado no primeiro apito —
 * seria uma tranca que muda de dono sem ninguém tocar nela.
 *
 * Um bloco da fila conta como trancado quando compartilha ao menos uma pessoa
 * com alguma tranca. Interseção, e não igualdade, porque o bloco encolhe
 * sozinho (quem entrou em quadra sai dele) e a tranca precisa sobreviver a
 * isso. Ninguém entra num bloco trancado, então interseção nunca é ambígua:
 * quem está preso não aparece em outro lugar da fila.
 */
export function estaTrancado(
  bloco: NextTeamSlot[],
  trancados: string[][] | null | undefined
): boolean {
  if (!trancados || trancados.length === 0) return false;
  const ids = bloco.filter((id): id is string => id != null);
  if (ids.length === 0) return false;
  return trancados.some((tranca) => tranca.some((id) => ids.includes(id)));
}

/** Índices dos times exibidos que estão trancados — é o que a tela consome. */
export function indicesTrancados(
  teams: NextTeamSlot[][],
  trancados: string[][] | null | undefined
): Set<number> {
  const set = new Set<number>();
  teams.forEach((time, i) => {
    if (estaTrancado(time, trancados)) set.add(i);
  });
  return set;
}

/** Liga/desliga a tranca de um bloco. Trancar guarda quem está nele AGORA;
 *  destrancar apaga toda tranca que encoste nesse pessoal. */
export function alternarTranca(
  trancados: string[][] | null | undefined,
  membros: string[]
): string[][] | null {
  const ids = membros.filter((id) => id != null);
  if (ids.length === 0) return trancados ?? null;
  const atuais = trancados ?? [];
  const encosta = (tranca: string[]) => tranca.some((id) => ids.includes(id));
  if (atuais.some(encosta)) {
    const resto = atuais.filter((tranca) => !encosta(tranca));
    return resto.length > 0 ? resto : null;
  }
  return [...atuais, [...ids]];
}

/** Descarta tranca de quem não está mais na fila — e encolhe a que perdeu
 *  gente. Sem isso a tranca de um time que já entrou em quadra ficaria
 *  guardada para sempre, prendendo esses nomes no bloco onde reaparecessem. */
export function sanearTrancas(
  fila: string[][] | null | undefined,
  trancados: string[][] | null | undefined
): string[][] | null {
  if (!trancados || trancados.length === 0) return null;
  const naFila = new Set((fila ?? []).flat());
  const vivas = trancados
    .map((tranca) => tranca.filter((id) => naFila.has(id)))
    .filter((tranca) => tranca.length > 0);
  return vivas.length > 0 ? vivas : null;
}

/**
 * Aplica uma fila nova SEM deixar a tranca ser contornada.
 *
 * A trava não pode viver só na tela: cada diálogo novo é uma porta por onde
 * uma trava de cliente vaza (foi assim com a trava de escalação em 30/08).
 * Aqui a regra mora onde a escrita acontece — quem está num time trancado é
 * removido de qualquer bloco que a tela mandou, e os blocos trancados voltam
 * para a posição que ocupavam na fila anterior.
 */
export function aplicarComTrancas(
  anterior: string[][] | null | undefined,
  novos: string[][],
  trancados: string[][] | null | undefined
): string[][] {
  if (!trancados || trancados.length === 0) return novos;
  const filaAnterior = anterior ?? [];
  // Onde cada bloco trancado estava, e quem ele guarda — a posição na fila é
  // parte da intenção ("esses dois entram em terceiro"), não só o elenco.
  const posicoes = new Map<number, string[]>();
  filaAnterior.forEach((bloco, i) => {
    if (estaTrancado(bloco, trancados)) posicoes.set(i, bloco);
  });
  if (posicoes.size === 0) return novos;
  const presos = new Set([...posicoes.values()].flat());
  const livres = novos
    .map((bloco) => bloco.filter((id) => !presos.has(id)))
    .filter((bloco) => bloco.length > 0);
  const resultado: string[][] = [];
  const ultimaTranca = Math.max(...posicoes.keys());
  // Percorre até acabarem as duas fontes. Posição trancada sem tranca e sem
  // bloco livre para ocupar simplesmente não vira linha — a fila compacta, e
  // nunca aparece um buraco (`undefined`) no meio dela.
  for (let i = 0; i <= ultimaTranca || livres.length > 0; i += 1) {
    const trancado = posicoes.get(i);
    if (trancado) resultado.push(trancado);
    else if (livres.length > 0) resultado.push(livres.shift()!);
  }
  return resultado;
}

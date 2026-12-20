/**
 * Sorteio na hora — a parte pura.
 *
 * Existe porque nenhum motor de sorteio cobre a decisão que o dono às vezes
 * quer tomar na quadra ("vamos tirar no nome"), e sem isso ele sai do app pra
 * usar um sorteador qualquer. Aqui não há fila, prioridade nem estrela: é
 * aleatório de verdade, e é esse o ponto.
 */

/** Passos da animação, do mais rápido ao mais lento. A desaceleração é o que
 *  faz o sorteio PARECER um sorteio — parar de uma vez lê como resultado
 *  pré-definido, mesmo sendo igualmente aleatório. */
export function passosDaRoleta(total: number): number[] {
  if (total <= 1) return [0];
  const passos: number[] = [];
  let intervalo = 55;
  let decorrido = 0;
  // ~2,2s de giro: curto o bastante pra não cansar num sorteio repetido,
  // longo o bastante pra dar suspense.
  while (decorrido < 2200) {
    passos.push(intervalo);
    decorrido += intervalo;
    intervalo = Math.round(intervalo * 1.13);
  }
  return passos;
}

/** Um índice ao acaso, com distribuição uniforme. */
export function sortearIndice(total: number): number {
  return Math.floor(Math.random() * total);
}

/**
 * `quantos` índices distintos, ao acaso.
 *
 * Sorteia SEM reposição: o mesmo nome não pode sair duas vezes na mesma
 * rodada. Feito por embaralhamento parcial (Fisher-Yates) em vez de sortear e
 * repetir enquanto der repetido — o laço ingênuo fica lento quando `quantos`
 * se aproxima de `total`, que é exatamente o caso de "sortear a ordem de todo
 * mundo".
 *
 * A ORDEM do resultado também é aleatória, e isso importa: sortear 3 de 8 e
 * devolver na ordem da lista entregaria de brinde uma informação que ninguém
 * pediu (quem estava primeiro). Aqui o primeiro sorteado é o primeiro da lista.
 */
export function sortearVarios(total: number, quantos: number): number[] {
  const n = Math.max(0, Math.min(quantos, total));
  const indices = Array.from({ length: total }, (_, i) => i);
  for (let i = 0; i < n; i++) {
    const j = i + Math.floor(Math.random() * (total - i));
    [indices[i], indices[j]] = [indices[j], indices[i]];
  }
  return indices.slice(0, n);
}

/** Tira vários de uma vez, pelas posições. Filtra num passo só em vez de
 *  remover um a um — assim nenhum índice desloca o seguinte no meio do
 *  caminho, que é o erro clássico dessa operação. */
export function removerVariosPorIndice<T>(itens: T[], indices: number[]): T[] {
  const alvo = new Set(indices);
  return itens.filter((_, i) => !alvo.has(i));
}

/** Tira o sorteado da lista — como quem risca o nome do papel para o próximo
 *  sorteio. Compara por posição, não por texto: dois "João" na mesma pelada
 *  são duas pessoas, e riscar os dois de uma vez seria errado. */
export function removerPorIndice<T>(itens: T[], indice: number): T[] {
  if (indice < 0 || indice >= itens.length) return itens;
  return [...itens.slice(0, indice), ...itens.slice(indice + 1)];
}

/** Normaliza para comparar nomes digitados: sem espaço sobrando, sem
 *  diferença de maiúscula, sem acento. Evita "Zeca" e "zeca " entrarem como
 *  dois participantes do mesmo sorteio. */
export function chaveDoNome(nome: string): string {
  return nome
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '');
}

/** Acrescenta um nome, recusando vazio e repetido. Devolve a lista original
 *  quando não há o que acrescentar, para a tela poder detectar o no-op. */
export function acrescentarNome(nomes: string[], bruto: string): string[] {
  const nome = bruto.trim();
  if (!nome) return nomes;
  const chave = chaveDoNome(nome);
  if (nomes.some((n) => chaveDoNome(n) === chave)) return nomes;
  return [...nomes, nome];
}

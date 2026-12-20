// Decisão do pull incremental — regra pura, sem rede.
//
// Todo pull começa pedindo um resumo barato ao servidor (`sync_mudancas()`,
// ~400 bytes: contagem + max(updated_at) por tabela, na visão do RLS do
// próprio usuário). Comparando com o resumo do pull anterior, três saídas:
//
// - nada mudou       → não busca nada;
// - mudou só tabela quente (peladas/members/events/event_participants)
//                    → busca parcial, só o que mudou;
// - mudou histórico, votação ou assinatura — ou QUALQUER dúvida (primeiro
//   pull, resumo indisponível, chave desconhecida) → releitura completa.
//
// A releitura completa é a rede: toda incerteza cai nela. O incremental só
// existe pro caminho quente medido em .specs/MEDICAO-TETO-2026-08-27.md —
// check-in com a bola rolando, ~103 KB de egress por escrita no desenho velho.

/** Resposta crua de `sync_mudancas()`. Os valores são comparados por
 *  igualdade estrutural, nunca interpretados — o cliente não precisa saber o
 *  que cada tabela conta, só SE mudou. */
export interface Resumo {
  agora: string;
  [tabela: string]: unknown;
}

export const TABELAS_PARCIAIS = ['peladas', 'members', 'events', 'event_participants'] as const;
export type TabelaParcial = (typeof TABELAS_PARCIAIS)[number];

export type DecisaoPull =
  | { tipo: 'completo' }
  | { tipo: 'nada' }
  | { tipo: 'parcial'; tabelas: Set<TabelaParcial> };

export function decidirPull(anterior: Resumo | null, atual: Resumo | null): DecisaoPull {
  // Sem resumo não há comparação: primeiro pull da sessão, RPC indisponível
  // (deploy antigo, offline), ou troca de conta. Tudo isso é releitura.
  if (!anterior || !atual) return { tipo: 'completo' };

  // União das chaves dos dois lados: chave que apareceu OU sumiu é mudança.
  const chaves = new Set([...Object.keys(anterior), ...Object.keys(atual)]);
  chaves.delete('agora'); // avança sempre; não é mudança de dado

  const mudadas: string[] = [];
  for (const chave of chaves) {
    const a = anterior[chave] ?? null;
    const b = atual[chave] ?? null;
    if (JSON.stringify(a) !== JSON.stringify(b)) mudadas.push(chave);
  }
  if (mudadas.length === 0) return { tipo: 'nada' };

  const parciais = new Set<TabelaParcial>();
  for (const chave of mudadas) {
    if ((TABELAS_PARCIAIS as readonly string[]).includes(chave)) {
      parciais.add(chave as TabelaParcial);
    } else {
      // Histórico, votação, assinatura, ou chave que este cliente nem
      // conhece (servidor mais novo): releitura completa.
      return { tipo: 'completo' };
    }
  }
  return { tipo: 'parcial', tabelas: parciais };
}

/** Quais eventos precisam ter a lista de participantes relida por inteiro.
 *
 *  Duas fontes, e as duas importam:
 *  - linhas de participante criadas/alteradas desde `desde` (INSERT/UPDATE
 *    aparecem no próprio updated_at delas);
 *  - eventos cujo updated_at avançou — inclui o carimbo que o DELETE de
 *    participante deixa no evento pai, porque linha apagada não aparece em
 *    nenhum "o que mudou desde X".
 *
 *  A comparação usa >= com precisão de milissegundo de propósito: o Postgres
 *  guarda microssegundos e o Date do JS não — arredondar pra baixo dos dois
 *  lados faria uma linha do mesmo milissegundo do corte parecer velha. O >=
 *  erra pro lado de reler um evento a mais, nunca a menos. */
export function eventosTocados(
  participantesMudados: { event_id: string }[],
  eventos: { id: string; updated_at?: string | null }[],
  desde: string
): Set<string> {
  const corte = new Date(desde).getTime();
  const tocados = new Set<string>();
  for (const p of participantesMudados) tocados.add(p.event_id);
  for (const e of eventos) {
    if (e.updated_at && new Date(e.updated_at).getTime() >= corte) tocados.add(e.id);
  }
  return tocados;
}

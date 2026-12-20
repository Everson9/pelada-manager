/**
 * Erros que já foram investigados, decididos e não vão ser corrigidos.
 *
 * O painel de erros só serve enquanto cada linha ali pedir uma ação. Erro
 * conhecido, com decisão registrada, reaparecendo todo dia empurra pra baixo o
 * que precisa de gente — e um painel que ninguém abre é pior que painel nenhum.
 *
 * Entrar aqui exige três coisas: causa entendida, decisão escrita e o motivo
 * junto. Não é lugar de calar erro que incomoda; é lugar de calar erro que já
 * respondemos.
 */

type RuidoConhecido = {
  /** O que reconhece a mensagem. */
  casa: (mensagem: string) => boolean;
  /** Por que este erro não vira linha no painel. */
  porque: string;
};

const CONHECIDOS: RuidoConhecido[] = [
  {
    // Decidido em 2026-08-27, com a prova no `dist/`: o #419 é o descompasso de
    // hidratação entre `React.lazy` e o HTML estático do export do Expo. Não é
    // defeito de tela, não quebra fluxo nenhum, e corrigir exigiria abandonar o
    // carregamento tardio das telas — que é o que mantém o bundle pequeno.
    // Ele só passou a aparecer no painel em 28/08, quando o ouvinte de
    // `window.error` foi instalado; antes acontecia igual, sem ninguém ver.
    casa: (m) => /Minified React error #419/i.test(m) || /(?:^|\W)#419(?:\W|$)/.test(m),
    porque: 'React #419 (lazy + HTML estático) — decidido em 27/08 que não se corrige',
  },
];

/** Diz se a mensagem é ruído já decidido — e qual decisão, para quem for ler. */
export function ruidoConhecido(mensagem: string): string | null {
  for (const item of CONHECIDOS) {
    if (item.casa(mensagem)) return item.porque;
  }
  return null;
}

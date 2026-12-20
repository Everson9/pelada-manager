/** Escala de movimento do `.specs/DESIGN.md` — 4 degraus, nada entre eles.
 *  Substitui as 10 durações soltas (90 a 1400ms) que cada componente escolhia
 *  sozinho, e que faziam o mesmo gesto ter velocidade diferente conforme a tela.
 *
 *  Como escolher o degrau: o gesto responde a um TOQUE (`instant`), um elemento
 *  entra ou sai de cena (`quick`), uma folha/gaveta se abre (`smooth`), ou é
 *  comemoração (`celebrate`). Nada entre 260 e 700, e nada acima de 700 que não
 *  seja festa. Animação decorativa que roda sozinha em loop não entra. */
export const motion = {
  /** reação a toque — escala de botão, realce ao pressionar */
  instant: 120,
  /** aparecer/sumir, troca de estado */
  quick: 180,
  /** folha modal, gaveta, expandir card */
  smooth: 260,
  /** conquista, gol, confete */
  celebrate: 700,
} as const;

export type MotionToken = keyof typeof motion;

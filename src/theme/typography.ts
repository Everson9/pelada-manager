import type { TextStyle } from 'react-native';

/** Famílias carregadas em `app/_layout.tsx`. Só estas duas existem: peso
 *  abaixo de 600 não entra neste app (a Barlow é condensada e peso leve some).
 *  Usadas onde a tela quer a voz do estádio — título, número, marca. O resto
 *  do texto corre na fonte do sistema com `fontWeight`, e é assim de propósito:
 *  texto de leitura em condensada cansa. */
export const typography = {
  display: 'BarlowCondensed_800ExtraBold',
  displayBold: 'BarlowCondensed_700Bold',
} as const;

/** Escala de texto do `.specs/DESIGN.md` — 7 degraus, nada entre eles.
 *  Substitui os 27 tamanhos soltos (8 a 34px) que a tela inventava um a um.
 *
 *  Por que existem DUAS formas de consumir (`fontSizes` e `text`):
 *  `fontSizes.body` troca só o número, sem tocar em peso ou tracking — é o que
 *  a migração mecânica usa, porque mudar peso junto seria mudança visual
 *  escondida numa troca de token. `text.body` é o degrau inteiro, para tela
 *  nova ou para quando a sessão estiver de fato redesenhando aquele texto. */
export const fontSizes = {
  display: 34,
  title: 24,
  heading: 18,
  body: 15,
  label: 13,
  caption: 11,
  /** Mesmo px do `caption`: o que separa os dois é peso, tracking e CAIXA ALTA. */
  overline: 11,
} as const;

export type FontSizeToken = keyof typeof fontSizes;

/** O degrau inteiro. `letterSpacing` negativo só acima de 24px, e no máximo
 *  -0.5 — o piso de legibilidade da casa está no `.specs/DESIGN.md`. */
export const text = {
  /** placar, número de gol, tela de conquista */
  display: { fontSize: fontSizes.display, fontWeight: '900', letterSpacing: -0.5, lineHeight: 38 },
  /** cabeçalho de tela */
  title: { fontSize: fontSizes.title, fontWeight: '800', letterSpacing: -0.2, lineHeight: 28 },
  /** cabeçalho de seção e de card */
  heading: { fontSize: fontSizes.heading, fontWeight: '800', letterSpacing: 0, lineHeight: 23 },
  /** texto de leitura, nome de jogador */
  body: { fontSize: fontSizes.body, fontWeight: '700', letterSpacing: 0, lineHeight: 21 },
  /** rótulo de campo, botão */
  label: { fontSize: fontSizes.label, fontWeight: '700', letterSpacing: 0.4, lineHeight: 18 },
  /** apoio, data, contador */
  caption: { fontSize: fontSizes.caption, fontWeight: '700', letterSpacing: 0.8, lineHeight: 15 },
  /** etiqueta em CAIXA ALTA — quem escreve o `textTransform` é a tela */
  overline: { fontSize: fontSizes.overline, fontWeight: '900', letterSpacing: 1.2, lineHeight: 15 },
} satisfies Record<FontSizeToken, TextStyle>;

/** A landing do navegador é outra superfície: ela não é usada com o polegar a
 *  30cm do rosto, é lida de longe e precisa parar quem está passando. A escala
 *  do app para em 34 porque foi derivada das telas de mão — forçar o herói da
 *  página de venda a caber nela apagaria o herói.
 *
 *  Por isso `display` ganha dois irmãos maiores, e **só a landing os usa**:
 *  `hero` no celular e `heroWide` quando há largura de sobra. Tela de app que
 *  pedir um destes está pedindo a coisa errada — o degrau grande do app é
 *  `fontSizes.display`. */
export const landingSizes = {
  hero: 48,
  heroWide: 68,
} as const;

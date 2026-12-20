// Single source of truth for the app's palette. The visual language is a
// floodlit stadium: midnight-blue stands, electric-lime action and warm gold
// for the moments that deserve attention.
export const colors = {
  // Surfaces (darkest → lightest)
  bg: '#06111F',
  surface: '#0C1D31',
  surfaceRaised: '#122A45',
  border: '#1D3A59',
  borderStrong: '#295274',

  // Text
  textPrimary: '#F2F7FF',
  textSecondary: '#A8B9CE',
  textMuted: '#6C829C',

  // Brand
  primary: '#C8FF3D',
  primaryPressed: '#A6E322',
  primaryMuted: 'rgba(200, 255, 61, 0.14)',
  gold: '#FFC857',
  goldMuted: 'rgba(255, 200, 87, 0.16)',
  /** Terceiro lugar. Vivia como literal solto no pódio do Ranking. */
  bronze: '#C77B4A',

  // Teams
  teamA: '#4C9AFF',
  teamB: '#FF6B6B',

  // Status
  danger: '#FF8585',
  dangerBg: '#351725',
  dangerMuted: 'rgba(255, 133, 133, 0.12)',
  warning: '#FFC857',

  /** Prata do pódio — irmão de `gold` e `bronze`, e o único dos três que vivia
   *  como literal solto (em `RankingPodium`). */
  silver: '#7FA4C6',
  /** Roxo de "notas recebidas" no atalho de rodada. */
  lilac: '#D9A7FF',

  // Misc
  overlay: 'rgba(2, 8, 17, 0.78)',
  white: '#ffffff',
  /** Sombra do sistema. Existe como token só para não haver hex solto em tela —
   *  o valor é preto puro mesmo, e a intensidade vem de `shadowOpacity`. */
  shadow: '#000',
  /** Moldura ao redor da coluna do app no navegador. Mais escura que `bg` de
   *  propósito: sem contraste nenhum a coluna some no fundo e a tela volta a
   *  parecer esticada. */
  canvas: '#020812',
  /** Fundo do recorte de foto (posição/avatar), onde a imagem precisa de um
   *  campo mais escuro que a superfície para a silhueta aparecer. */
  photoBackdrop: '#08151a',
} as const;

/** Cor de fundo do avatar de quem não subiu foto. Seis matizes distintos, para
 *  que duas pessoas lado a lado dificilmente caiam na mesma. A escolha é por
 *  hash do nome — não é decoração, é identificação. */
export const avatarPalette = ['#4a8fe0', '#3ddc84', '#f0b840', '#e0603d', '#a76ee0', '#3dc7dc'] as const;

export const gradients = {
  surface: ['#173756', colors.surface] as const,
  primary: ['#E7FF8B', colors.primary] as const,
  hero: ['#153C62', '#0A1D32', colors.bg] as const,
  pitch: ['#123C47', '#0A222E'] as const,
};

export const radii = {
  sm: 10,
  md: 14,
  lg: 20,
  pill: 999,
};

export const spacing = {
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 24,
};

import type Ionicons from '@expo/vector-icons/Ionicons';

/**
 * Os números que dá pra contestar, com rótulo e ícone.
 *
 * Vive fora das telas porque duas precisam dele: quem contesta ("Contestar
 * meus dados") e quem decide ("Aprovar contestações"). Duplicar a lista faria
 * a tela de aprovação mostrar `defesas_dia` cru assim que um campo novo
 * entrasse só do outro lado.
 *
 * A lista precisa espelhar `v_allowed_keys` de `submit_stat_contestation`
 * (migration `20260817005000`) — o servidor recusa chave fora de lá.
 */
export const CONTESTABLE_FIELDS: {
  key: 'gols_dia' | 'assistencias_dia' | 'faltas_dia' | 'desarmes_dia' | 'defesas_dificeis_dia' | 'defesas_dia' | 'dribles_dia';
  label: string;
  icon: keyof typeof Ionicons.glyphMap;
}[] = [
  { key: 'gols_dia', label: 'Gols', icon: 'football-outline' },
  { key: 'assistencias_dia', label: 'Assistências', icon: 'locate-outline' },
  { key: 'desarmes_dia', label: 'Desarmes', icon: 'shield-outline' },
  { key: 'defesas_dificeis_dia', label: 'Defesas difíceis', icon: 'hand-left-outline' },
  { key: 'defesas_dia', label: 'Defesas', icon: 'hand-right-outline' },
  { key: 'dribles_dia', label: 'Dribles', icon: 'flash-outline' },
  { key: 'faltas_dia', label: 'Faltas', icon: 'square-outline' },
];

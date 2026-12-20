import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Avatar } from '@/src/components/Avatar';
import { colors, radii } from '@/src/theme/colors';
import { fontSizes } from '@/src/theme/typography';

export interface RosterPlayer {
  memberId: string;
  name: string;
  isGoalkeeper: boolean;
  fotoUrl?: string;
  /**
   * Nota da classificação, quando a pelada usa e quem está olhando pode ver.
   *
   * Ausente é ausente: quem nunca foi classificado não mostra estrela nenhuma,
   * e **nunca** mostra três. O `?? 3` existe pra distribuir times, não pra
   * afirmar na cara de alguém que ele é mediano — ver
   * `.specs/features/equilibrio-visivel/spec.md` (EQV-05).
   */
  stars?: number;
}

interface TeamsRosterProps {
  teamA: RosterPlayer[];
  teamB: RosterPlayer[];
  colorA: string;
  colorB: string;
  selectedMemberId?: string | null;
  onSelectPlayer?: (memberId: string) => void;
  /** Label on the goalkeeper badge — caller decides the wording since it
   *  depends on pelada config (goleiroMode + goleiroFixo), not anything this
   *  component knows. Defaults to the generic "pinned last of the chunk"
   *  case, where nothing about the position is actually locked in. */
  goalkeeperLabel?: string;
  /** Time com a vaga do GOL aberta — desde 29/08 o sorteio não fantasia mais
   *  goleiro, então essa vaga é estado normal, não erro. Quando `onPressVaga`
   *  existe, ela vira um lugar tocável para pôr alguém ali. */
  vagaDeGolA?: boolean;
  vagaDeGolB?: boolean;
  onPressVaga?: (teamId: 'A' | 'B') => void;
}

/** A vaga aberta ocupa uma linha como qualquer jogador ocuparia. */
const VAGA = 'vaga-do-gol' as const;
type Celula = RosterPlayer | typeof VAGA | null;

/** Side-by-side name list, row-aligned — replaces the pitch/formation visual,
 *  which read as clutter for something whose only job is "who's on which
 *  team, tap to log an event." No formation math, no jersey graphics. */
export function TeamsRoster({
  teamA,
  teamB,
  colorA,
  colorB,
  selectedMemberId,
  onSelectPlayer,
  goalkeeperLabel = 'GOLEIRO',
  vagaDeGolA = false,
  vagaDeGolB = false,
  onPressVaga,
}: TeamsRosterProps) {
  // Mantém o goleiro sempre na última linha do seu respectivo time — e a vaga
  // do gol, quando existe, ocupa exatamente esse lugar.
  const goalkeeperLast = (team: RosterPlayer[]) =>
    [...team].sort((a, b) => Number(a.isGoalkeeper) - Number(b.isGoalkeeper));
  const comVaga = (team: RosterPlayer[], vaga: boolean): Celula[] =>
    vaga ? [...goalkeeperLast(team), VAGA] : goalkeeperLast(team);
  const orderedTeamA = comVaga(teamA, vagaDeGolA);
  const orderedTeamB = comVaga(teamB, vagaDeGolB);
  const rowCount = Math.max(orderedTeamA.length, orderedTeamB.length);
  const rows = Array.from({ length: rowCount }, (_, i) => [orderedTeamA[i] ?? null, orderedTeamB[i] ?? null] as const);

  return (
    <View style={styles.wrapper}>
      {rows.map((pair, i) => (
        <View key={i} style={styles.row}>
          <RosterCell
            player={pair[0]}
            color={colorA}
            align="left"
            selected={pair[0] !== VAGA && pair[0]?.memberId === selectedMemberId}
            onPress={onSelectPlayer}
            onPressVaga={onPressVaga ? () => onPressVaga('A') : undefined}
            goalkeeperLabel={goalkeeperLabel}
          />
          <RosterCell
            player={pair[1]}
            color={colorB}
            align="right"
            selected={pair[1] !== VAGA && pair[1]?.memberId === selectedMemberId}
            onPress={onSelectPlayer}
            onPressVaga={onPressVaga ? () => onPressVaga('B') : undefined}
            goalkeeperLabel={goalkeeperLabel}
          />
        </View>
      ))}
      {rowCount === 0 && <Text style={styles.empty}>Aguardando sorteio</Text>}
    </View>
  );
}

function RosterCell({
  player,
  color,
  align,
  selected,
  onPress,
  onPressVaga,
  goalkeeperLabel,
}: {
  player: Celula;
  color: string;
  align: 'left' | 'right';
  selected?: boolean;
  onPress?: (memberId: string) => void;
  onPressVaga?: () => void;
  goalkeeperLabel: string;
}) {
  if (player === VAGA) {
    const rotulo = (
      <View style={[styles.cellInner, align === 'right' && styles.cellInnerReverse]}>
        <View style={styles.vagaAvatar}>
          <Text style={styles.vagaAvatarText}>?</Text>
        </View>
        <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
          <Text style={[styles.vagaTitulo, { textAlign: align }]} numberOfLines={1}>
            Vaga do gol
          </Text>
          <Text style={[styles.vagaAjuda, { textAlign: align }]} numberOfLines={1}>
            {onPressVaga ? 'Tocar para pôr alguém' : 'Sem goleiro'}
          </Text>
        </View>
      </View>
    );
    if (!onPressVaga) return <View style={[styles.cell, styles.vagaCell]}>{rotulo}</View>;
    return (
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Preencher a vaga do gol"
        style={[styles.cell, styles.vagaCell]}
        onPress={onPressVaga}
      >
        {rotulo}
      </Pressable>
    );
  }
  if (!player) return <View style={styles.cellEmpty} />;
  const accentWidthKey = align === 'left' ? 'borderLeftWidth' : 'borderRightWidth';
  const accentColorKey = align === 'left' ? 'borderLeftColor' : 'borderRightColor';
  const content = (
    <View style={[styles.cellInner, align === 'right' && styles.cellInnerReverse]}>
      <Avatar name={player.name} size={32} uri={player.fotoUrl} />
      <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
        <Text style={[styles.name, { textAlign: align }]} numberOfLines={1}>
          {player.name}
        </Text>
        {(player.isGoalkeeper || player.stars != null) && (
          <View
            style={[
              styles.metaRow,
              align === 'right' && styles.metaRowReverse,
            ]}
          >
            {player.isGoalkeeper && (
              <View style={[styles.gkBadge, { backgroundColor: `${color}26` }]}>
                <Text style={[styles.gkBadgeText, { color }]}>{goalkeeperLabel}</Text>
              </View>
            )}
            {player.stars != null && (
              <Text style={styles.stars}>{'★'.repeat(player.stars)}</Text>
            )}
          </View>
        )}
      </View>
    </View>
  );
  return (
    <Pressable accessibilityRole="button"
      style={[
        styles.cell,
        { [accentWidthKey]: 3, [accentColorKey]: color },
        player.isGoalkeeper && { backgroundColor: `${color}14`, borderColor: `${color}75` },
        selected && { backgroundColor: `${color}14`, borderColor: color },
      ]}
      onPress={onPress ? () => onPress(player.memberId) : undefined}
      disabled={!onPress}
    >
      {content}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  wrapper: { gap: 8 },
  row: { flexDirection: 'row', alignItems: 'stretch', gap: 10 },
  cell: {
    flex: 1,
    minWidth: 0,
    paddingHorizontal: 10,
    paddingVertical: 9,
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.bg,
  },
  cellEmpty: {
    flex: 1,
    minWidth: 0,
    borderRadius: radii.md,
    borderWidth: 1,
    borderStyle: 'dashed',
    borderColor: colors.border,
    opacity: 0.4,
  },
  // A vaga é tracejada de propósito: lê como lugar guardado, não como jogador.
  vagaCell: {
    borderStyle: 'dashed',
    borderColor: colors.borderStrong,
    backgroundColor: 'transparent',
  },
  vagaAvatar: {
    width: 32,
    height: 32,
    borderRadius: 16,
    borderWidth: 1,
    borderStyle: 'dashed',
    borderColor: colors.borderStrong,
    alignItems: 'center',
    justifyContent: 'center',
  },
  vagaAvatarText: { color: colors.textMuted, fontSize: fontSizes.body, fontWeight: '900' },
  vagaTitulo: { color: colors.textSecondary, fontSize: 13.5, fontWeight: '800' },
  vagaAjuda: { color: colors.textMuted, fontSize: fontSizes.caption },
  cellInner: { flexDirection: 'row', alignItems: 'center', gap: 9 },
  cellInnerReverse: { flexDirection: 'row-reverse' },
  name: { color: colors.textPrimary, fontSize: 13.5, fontWeight: '700' },
  gkBadge: {
    borderRadius: radii.pill,
    paddingHorizontal: 6,
    paddingVertical: 1,
  },
  gkBadgeText: { fontSize: fontSizes.caption, fontWeight: '900', letterSpacing: 0.4 },
  metaRow: { flexDirection: 'row', alignItems: 'center', gap: 5, flexWrap: 'wrap' },
  metaRowReverse: { flexDirection: 'row-reverse' },
  // Estrela discreta de propósito: é informação de apoio pra decidir uma troca,
  // não um selo de status pendurado no nome de ninguém.
  stars: { color: colors.gold, fontSize: fontSizes.caption, letterSpacing: 0.5 },
  empty: { color: colors.textMuted, fontSize: fontSizes.label, textAlign: 'center', paddingVertical: 16 },
});

import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Avatar } from '@/src/components/Avatar';
import type { RankedPlayer } from '@/src/state/seasons';
import { colors, radii, spacing } from '@/src/theme/colors';
import { fontSizes } from '@/src/theme/typography';

const PODIUM_HEIGHT = [78, 112, 62] as const; // [2º, 1º, 3º] na ordem de exibição
const PODIUM_COLOR = [colors.silver, colors.gold, colors.bronze] as const;

export function RankingPodium({
  players,
  fotoById,
  onPlayerPress,
}: {
  players: RankedPlayer[];
  fotoById: Map<string, string | null | undefined>;
  onPlayerPress?: (memberId: string) => void;
}) {
  const podium = players.slice(0, 3);
  const podiumDisplay = [podium[1], podium[0], podium[2]];

  return (
    <View style={styles.section}>
      <Text style={styles.headingText}>PÓDIO DA TEMPORADA</Text>
      <View style={styles.row}>
        {podiumDisplay.map((player, index) => {
          const position = index === 1 ? 1 : index === 0 ? 2 : 3;
          return player ? (
            <View key={player.memberId} style={[styles.slot, index === 1 && styles.slotWinner]} testID={`podium-player-${position}`}>
              <Pressable
                style={({ pressed }) => [styles.identityCard, { borderColor: PODIUM_COLOR[index] }, pressed && styles.identityCardPressed]}
                onPress={() => onPlayerPress?.(player.memberId)}
                disabled={!onPlayerPress}
                accessibilityRole={onPlayerPress ? 'button' : undefined}
                accessibilityLabel={onPlayerPress ? `Ver carta de ${player.name}` : undefined}
              >
                <Text style={[styles.rankLabel, { color: PODIUM_COLOR[index] }]}>{position}º LUGAR</Text>
                <Avatar name={player.name} size={index === 1 ? 52 : 42} uri={fotoById.get(player.memberId)} />
                <Text style={styles.name} numberOfLines={1}>{player.name}</Text>
              </Pressable>
              <View testID={`podium-base-${position}`} style={[styles.block, { height: PODIUM_HEIGHT[index], backgroundColor: PODIUM_COLOR[index] }]}>
                <Text style={styles.position}>{position}</Text>
              </View>
            </View>
          ) : (
            <View key={`empty-${index}`} style={styles.slot} />
          );
        })}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  section: { backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border, borderRadius: radii.lg, paddingTop: spacing.md, overflow: 'hidden' },
  headingText: { alignSelf: 'center', color: colors.textSecondary, fontSize: fontSizes.caption, fontWeight: '900', letterSpacing: 1.2 },
  row: { flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'center', gap: 6, paddingHorizontal: spacing.sm, paddingTop: spacing.md },
  slot: { alignItems: 'center', flex: 1, maxWidth: 112 },
  slotWinner: { zIndex: 1 },
  identityCard: { width: '100%', minHeight: 94, borderWidth: 1, borderRadius: radii.md, backgroundColor: colors.surfaceRaised, alignItems: 'center', justifyContent: 'center', paddingVertical: 7, marginBottom: 6 },
  identityCardPressed: { opacity: 0.72, transform: [{ scale: 0.98 }] },
  rankLabel: { fontSize: fontSizes.caption, fontWeight: '900', letterSpacing: 0.8, marginBottom: 5 },
  name: { color: colors.textPrimary, fontSize: fontSizes.label, fontWeight: '900', marginTop: 5, paddingHorizontal: 4 },
  block: { width: '100%', borderTopLeftRadius: radii.md, borderTopRightRadius: radii.md, alignItems: 'center', justifyContent: 'flex-start', paddingTop: 9, borderWidth: 1, borderBottomWidth: 0, borderColor: 'rgba(255, 255, 255, 0.24)' },
  position: { color: colors.bg, fontSize: 22, fontWeight: '900', letterSpacing: 0 },
});

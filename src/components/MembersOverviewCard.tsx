import { Pressable, StyleSheet, Text, View } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';

import { Avatar } from '@/src/components/Avatar';
import { colors, radii, spacing } from '@/src/theme/colors';
import type { Member } from '@/src/state/types';
import { fontSizes } from '@/src/theme/typography';

const PREVIEW_COUNT = 6;

interface MembersOverviewCardProps {
  members: Member[];
  onOpenAll: () => void;
}

/** Compact pelada-roster header: shows the first few members with avatars and a
 *  tappable "ver todos" that opens the full list — replaces the old dense chip
 *  wall so a big pelada doesn't flood the screen. */
export function MembersOverviewCard({ members, onOpenAll }: MembersOverviewCardProps) {
  if (members.length === 0) return null;
  const preview = members.slice(0, PREVIEW_COUNT);
  const extra = members.length - preview.length;

  return (
    <Pressable accessibilityRole="button"
      style={({ pressed }) => [styles.card, pressed && styles.cardPressed]}
      onPress={onOpenAll}
    >
      <View style={styles.headerRow}>
        <View style={styles.titleRow}>
          <Ionicons name="people" size={15} color={colors.primary} />
          <Text accessibilityRole="header" style={styles.title}>Membros da pelada</Text>
          <View style={styles.countBadge}>
            <Text style={styles.countText}>{members.length}</Text>
          </View>
        </View>
        <View style={styles.seeAllRow}>
          <Text style={styles.seeAll}>ver todos</Text>
          <Ionicons name="chevron-forward" size={14} color={colors.textSecondary} />
        </View>
      </View>

      <View style={styles.avatarRow}>
        {preview.map((m) => (
          <View key={m.id} style={styles.avatarItem}>
            <Avatar name={m.name} size={38} uri={m.fotoUrl} />
            <Text style={styles.avatarName} numberOfLines={1}>
              {m.name.split(/\s+/)[0]}
            </Text>
          </View>
        ))}
        {extra > 0 && (
          <View style={styles.avatarItem}>
            <View style={styles.moreCircle}>
              <Text style={styles.moreText}>+{extra}</Text>
            </View>
            <Text style={styles.avatarName}>mais</Text>
          </View>
        )}
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: colors.surface,
    borderRadius: radii.lg,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.md,
    marginBottom: 18,
  },
  cardPressed: { borderColor: colors.borderStrong, backgroundColor: colors.surfaceRaised },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: spacing.md,
  },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  title: {
    color: colors.textSecondary,
    fontSize: fontSizes.label,
    fontWeight: '700',
    textTransform: 'uppercase',
  },
  countBadge: {
    backgroundColor: colors.primaryMuted,
    borderRadius: radii.pill,
    paddingHorizontal: 8,
    paddingVertical: 1,
    minWidth: 22,
    alignItems: 'center',
  },
  countText: { color: colors.primary, fontSize: 12, fontWeight: '800' },
  seeAllRow: { flexDirection: 'row', alignItems: 'center', gap: 2 },
  seeAll: { color: colors.textSecondary, fontSize: 12, fontWeight: '600' },
  avatarRow: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.md },
  avatarItem: { alignItems: 'center', width: 46, gap: 4 },
  avatarName: { color: colors.textSecondary, fontSize: fontSizes.caption, maxWidth: 46 },
  moreCircle: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: colors.surfaceRaised,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    alignItems: 'center',
    justifyContent: 'center',
  },
  moreText: { color: colors.textPrimary, fontSize: fontSizes.label, fontWeight: '800' },
});

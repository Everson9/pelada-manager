import { Pressable, StyleSheet, Text, View } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { Avatar } from './Avatar';
import { colors } from '@/src/theme/colors';
import { fontSizes } from '@/src/theme/typography';

interface ParticipantRowProps {
  memberId: string;
  name: string;
  fotoUrl?: string;
  position?: number | null;
  /** Small "Motivo: ..." line under the name — waitlist reason, saída motivo, etc. */
  subtitle?: string;
  onOpenActions: (memberId: string) => void;
}

export function ParticipantRow({
  memberId,
  name,
  fotoUrl,
  position,
  subtitle,
  onOpenActions,
}: ParticipantRowProps) {
  return (
    <Pressable accessibilityRole="button" style={styles.row} onPress={() => onOpenActions(memberId)}>
      <Avatar name={name} size={28} uri={fotoUrl} />
      <View style={styles.nameCol}>
        <Text style={styles.name} numberOfLines={1}>
          {name}
        </Text>
        {subtitle && (
          <Text style={styles.reason} numberOfLines={1}>
            {subtitle}
          </Text>
        )}
      </View>
      {position && <Text style={styles.priorityBadge}>#{position}</Text>}
      <Text style={styles.actionLabel}>Alterar</Text>
      <Ionicons name="ellipsis-vertical" size={16} color={colors.textSecondary} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 10,
    paddingHorizontal: 16,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
    gap: 10,
  },
  nameCol: { flex: 1, minWidth: 0, gap: 1 },
  name: { fontSize: 16, color: colors.textPrimary },
  reason: { fontSize: fontSizes.caption, color: colors.textMuted },
  priorityBadge: { color: colors.primary, fontSize: fontSizes.label, fontWeight: '800' },
  actionLabel: { color: colors.primary, fontSize: 12, fontWeight: '700' },
});

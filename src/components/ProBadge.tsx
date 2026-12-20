import { StyleSheet, Text, View } from 'react-native';
import { Image } from 'expo-image';

import { colors, radii } from '@/src/theme/colors';
import { fontSizes } from '@/src/theme/typography';

const PRO_EMBLEM = require('../../assets/navigation/pro-emblem.webp');

interface ProBadgeProps {
  label?: string;
  size?: 'compact' | 'standard';
  iconOnly?: boolean;
}

/** Shared premium-plan mark. Keeps the Pro treatment consistent everywhere. */
export function ProBadge({ label = 'PRO', size = 'compact', iconOnly = false }: ProBadgeProps) {
  if (iconOnly) return <Image source={PRO_EMBLEM} contentFit="contain" style={styles.iconOnly} />;

  const standard = size === 'standard';
  return (
    <View style={[styles.badge, standard && styles.badgeStandard]}>
      <Image source={PRO_EMBLEM} contentFit="contain" style={[styles.emblem, standard && styles.emblemStandard]} />
      <Text style={[styles.label, standard && styles.labelStandard]}>{label}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  badge: { flexDirection: 'row', alignItems: 'center', gap: 3, backgroundColor: colors.primary, borderRadius: radii.pill, paddingLeft: 3, paddingRight: 7, paddingVertical: 2 },
  badgeStandard: { gap: 4, paddingLeft: 4, paddingRight: 10, paddingVertical: 4 },
  emblem: { width: 14, height: 14 },
  emblemStandard: { width: 18, height: 18 },
  label: { color: colors.bg, fontSize: fontSizes.caption, fontWeight: '900', letterSpacing: 0.45 },
  labelStandard: { fontSize: fontSizes.caption, letterSpacing: 0.5 },
  iconOnly: { width: 16, height: 16 },
});

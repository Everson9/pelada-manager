import type { ReactNode } from 'react';
import { Image } from 'expo-image';
import { StyleSheet, Text, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { colors, gradients, radii, spacing } from '@/src/theme/colors';
import { fontSizes, typography } from '@/src/theme/typography';

interface PeladaHeroProps {
  eyebrow: string;
  title: string;
  subtitle?: string;
  /** Pelada Pro branding (see PeladaSettingsModal) — undefined/null just
   *  leaves the hero exactly as it was before this existed. */
  crestUrl?: string | null;
  children?: ReactNode;
}

/** The recurring visual anchor for a pelada: a small floodlit scoreboard. */
export function PeladaHero({ eyebrow, title, subtitle, crestUrl, children }: PeladaHeroProps) {
  return (
    <LinearGradient colors={gradients.surface} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.hero}>
      <View pointerEvents="none" style={styles.line} />
      {!!crestUrl && <Image source={{ uri: crestUrl }} contentFit="contain" cachePolicy="memory-disk" style={styles.crest} />}
      <View style={styles.copy}>
        <Text style={styles.eyebrow}>{eyebrow}</Text>
        <Text accessibilityRole="header"
          style={styles.title}
          numberOfLines={1}
          adjustsFontSizeToFit
          minimumFontScale={0.5}
        >
          {title}
        </Text>
        {!!subtitle && <Text style={styles.subtitle} numberOfLines={1}>{subtitle}</Text>}
      </View>
      {!!children && <View style={styles.actions}>{children}</View>}
    </LinearGradient>
  );
}

const styles = StyleSheet.create({
  hero: {
    minHeight: 104,
    borderRadius: radii.lg,
    overflow: 'hidden',
    padding: spacing.md,
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: colors.borderStrong,
    marginBottom: spacing.md,
    shadowColor: colors.shadow,
    shadowOpacity: 0.28,
    shadowRadius: 18,
    shadowOffset: { width: 0, height: 10 },
  },
  crest: { width: 64, height: 64, marginRight: spacing.lg, zIndex: 1 },
  copy: { flex: 1, minWidth: 0, zIndex: 1 },
  eyebrow: { color: colors.primary, fontFamily: typography.displayBold, fontSize: fontSizes.label, letterSpacing: 1.6, marginBottom: 4 },
  title: { color: colors.textPrimary, fontFamily: typography.display, fontSize: fontSizes.display, lineHeight: 35, letterSpacing: 0.1 },
  subtitle: { color: colors.textSecondary, fontSize: 12, marginTop: 5, fontWeight: '600' },
  actions: { flexDirection: 'row', alignItems: 'center', gap: 2, zIndex: 1, marginLeft: spacing.sm },
  line: { position: 'absolute', height: 1, width: '120%', backgroundColor: colors.borderStrong, bottom: 18, left: -30, transform: [{ rotate: '-13deg' }] },
});

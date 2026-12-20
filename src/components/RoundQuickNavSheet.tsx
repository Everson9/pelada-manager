import { useEffect, useState } from 'react';
import { Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import Animated, { runOnJS, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import Ionicons from '@expo/vector-icons/Ionicons';
import { Image } from 'expo-image';
import { colors, radii, spacing } from '@/src/theme/colors';
import { insetBarraInferior } from '@/src/theme/insets';
import { ProBadge } from './ProBadge';
import type { NavMenuItem } from './NavMenuDrawer';
import { motion } from '@/src/theme/motion';
import { fontSizes } from '@/src/theme/typography';

interface RoundQuickNavSheetProps {
  visible: boolean;
  items: NavMenuItem[];
  activeKey?: string;
  onClose: () => void;
}

const ROUND_ICON: Record<string, { icon: keyof typeof Ionicons.glyphMap; color: string; tint: string }> = {
  resumo: { icon: 'podium', color: colors.gold, tint: colors.goldMuted },
  votacao: { icon: 'pie-chart', color: colors.primary, tint: colors.primaryMuted },
  partidas: { icon: 'football', color: colors.teamA, tint: 'rgba(76, 154, 255, 0.16)' },
  vencedores: { icon: 'trophy', color: colors.gold, tint: colors.goldMuted },
  'notas-recebidas': { icon: 'sparkles', color: colors.lilac, tint: 'rgba(217, 167, 255, 0.16)' },
};

const ROUND_MENU_IMAGES: Record<string, number> = {
  resumo: require('../../assets/round-nav/resumo.webp'),
  votacao: require('../../assets/round-nav/votacao.webp'),
  partidas: require('../../assets/round-nav/partidas.webp'),
  vencedores: require('../../assets/round-nav/vencedores.webp'),
  'notas-recebidas': require('../../assets/round-nav/notas-recebidas.webp'),
};

function RoundNavIcon({ itemKey, active }: { itemKey: string; active: boolean }) {
  const item = ROUND_ICON[itemKey] ?? { icon: 'apps' as const, color: colors.primary, tint: colors.primaryMuted };
  const image = ROUND_MENU_IMAGES[itemKey];
  return (
    <View style={[styles.iconWrap, image ? styles.iconWrapImage : { backgroundColor: active ? colors.bg : item.tint }]}>
      {image ? <Image source={image} contentFit="contain" style={styles.menuImage} /> : <Ionicons name={item.icon} size={19} color={active ? colors.bg : item.color} />}
    </View>
  );
}

/** Quick nav between a PAST round's own screens (Resumo/Votação/Partidas/
 *  Vencedores/Notas recebidas) — deliberately a bottom sheet, not the same
 *  side drawer as the main app hamburger (NavMenuDrawer), so browsing an old
 *  round's tabs doesn't look/feel like the whole-app menu (user found the
 *  two indistinguishable, reusing one component for both). */
export function RoundQuickNavSheet({ visible, items, activeKey, onClose }: RoundQuickNavSheetProps) {
  const [mounted, setMounted] = useState(visible);
  const translateY = useSharedValue(200);
  const backdropOpacity = useSharedValue(0);

  useEffect(() => {
    if (visible) {
      setMounted(true);
      translateY.value = withTiming(0, { duration: motion.smooth });
      backdropOpacity.value = withTiming(1, { duration: motion.smooth });
    } else if (mounted) {
      translateY.value = withTiming(200, { duration: motion.quick });
      backdropOpacity.value = withTiming(0, { duration: motion.quick }, (finished) => {
        if (finished) runOnJS(setMounted)(false);
      });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible]);

  const sheetStyle = useAnimatedStyle(() => ({ transform: [{ translateY: translateY.value }] }));
  const backdropStyle = useAnimatedStyle(() => ({ opacity: backdropOpacity.value }));

  if (!mounted) return null;

  return (
    <Modal visible transparent animationType="none" onRequestClose={onClose}>
      <View style={styles.root}>
        <Pressable accessibilityRole="button" style={StyleSheet.absoluteFill} onPress={onClose}>
          <Animated.View style={[styles.backdrop, backdropStyle]} />
        </Pressable>
        <Animated.View style={[styles.sheet, sheetStyle]}>
          <View style={styles.handle} />
          <View style={styles.heading}>
            <View>
              <Text style={styles.eyebrow}>HISTÓRICO DA RODADA</Text>
              <Text accessibilityRole="header" style={styles.title}>Ver detalhes da pelada</Text>
            </View>
            <View style={styles.headingMark}><Ionicons name="albums-outline" size={17} color={colors.primary} /></View>
          </View>
          <View style={styles.items}>
            {items.map((item) => {
              const active = item.key === activeKey;
              return (
                <Pressable accessibilityRole="button"
                  key={item.key}
                  style={({ pressed }) => [styles.item, active && styles.itemActive, pressed && !active && styles.itemPressed]}
                  onPress={item.onPress}
                >
                  <RoundNavIcon itemKey={item.key} active={active} />
                  <View style={styles.itemCopy}>
                    <Text style={[styles.itemLabel, active && styles.itemLabelActive]} numberOfLines={1}>{item.label}</Text>
                    <Text style={[styles.itemHint, active && styles.itemHintActive]}>
                      {active ? 'Você está aqui' : 'Abrir nesta rodada'}
                    </Text>
                  </View>
                  {item.badge && (item.badge === 'PRO' ? <ProBadge /> : null)}
                  <Ionicons name="chevron-forward" size={16} color={active ? colors.bg : colors.textMuted} />
                </Pressable>
              );
            })}
          </View>
        </Animated.View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, justifyContent: 'flex-end' },
  backdrop: { flex: 1, backgroundColor: colors.overlay },
  sheet: {
    backgroundColor: colors.surface,
    borderTopLeftRadius: radii.lg,
    borderTopRightRadius: radii.lg,
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.sm,
    paddingBottom: spacing.xl + insetBarraInferior,
  },
  handle: { width: 36, height: 4, borderRadius: 2, backgroundColor: colors.border, alignSelf: 'center', marginBottom: spacing.md },
  heading: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: spacing.md },
  eyebrow: { color: colors.primary, fontSize: fontSizes.caption, fontWeight: '900', letterSpacing: 1 },
  title: { color: colors.textPrimary, fontSize: 19, fontWeight: '900', marginTop: 2 },
  headingMark: { width: 38, height: 38, borderRadius: 19, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.primaryMuted },
  items: { gap: 6 },
  item: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 10,
    paddingHorizontal: 10,
    borderRadius: radii.md,
    backgroundColor: colors.surfaceRaised,
    borderWidth: 1,
    borderColor: colors.border,
  },
  itemPressed: { backgroundColor: colors.bg },
  itemActive: { backgroundColor: colors.primary, borderColor: colors.primary },
  iconWrap: { width: 38, height: 38, borderRadius: 19, alignItems: 'center', justifyContent: 'center' },
  iconWrapImage: { backgroundColor: 'transparent' },
  menuImage: { width: 42, height: 42 },
  itemCopy: { flex: 1, gap: 1 },
  itemLabel: { color: colors.textPrimary, fontSize: 14, fontWeight: '800' },
  itemLabelActive: { color: colors.bg },
  itemHint: { color: colors.textMuted, fontSize: fontSizes.caption, fontWeight: '600' },
  itemHintActive: { color: 'rgba(6, 17, 31, 0.7)' },
});

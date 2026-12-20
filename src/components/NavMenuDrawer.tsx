import { useEffect, useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import Animated, { runOnJS, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import Ionicons from '@expo/vector-icons/Ionicons';
import { Image } from 'expo-image';
import { colors, radii, spacing } from '@/src/theme/colors';
import { ProBadge } from './ProBadge';
import { motion } from '@/src/theme/motion';
import { fontSizes } from '@/src/theme/typography';

const MENU_IMAGES: Record<string, number> = {
  'mark-pelada': require('../../assets/navigation/marcar-pelada.webp'),
  'my-card': require('../../assets/navigation/minha-carta.webp'),
  birthdays: require('../../assets/navigation/aniversariantes.webp'),
  invite: require('../../assets/navigation/convidar.webp'),
  manage: require('../../assets/navigation/gerenciar.webp'),
  classificacao: require('../../assets/navigation/classificacao.webp'),
  settings: require('../../assets/navigation/configuracoes.webp'),
  profile: require('../../assets/navigation/perfil.webp'),
  account: require('../../assets/navigation/seguranca.webp'),
  logout: require('../../assets/navigation/sair.webp'),
  'jogador-pro': require('../../assets/navigation/jogador-pro.webp'),
  financeiro: require('../../assets/navigation/financeiro.webp'),
  history: require('../../assets/navigation/historico.webp'),
  mural: require('../../assets/navigation/mural.webp'),
  mercado: require('../../assets/navigation/mercado.webp'),
  ranking: require('../../assets/navigation/ranking.webp'),
  subscriptions: require('../../assets/navigation/assinaturas.webp'),
};

export interface NavMenuItem {
  key: string;
  icon: keyof typeof Ionicons.glyphMap;
  label: string;
  onPress: () => void;
  /** Small pill after the label — used today for "PRO" on features that
   *  need a paid plan (Financeiro when the pelada isn't Pro yet). */
  badge?: string;
}

interface NavMenuDrawerProps {
  visible: boolean;
  items: NavMenuItem[];
  onClose: () => void;
}

const PANEL_WIDTH = 280;

/** Reusable side drawer (☰ menu) — slides in from the right, closes on backdrop tap.
 *  RN's Modal unmounts its children the instant `visible` flips false, which cuts off
 *  any Reanimated exit animation — so the panel/backdrop are driven manually here and
 *  the Modal itself stays mounted (animationType="none") until the exit finishes. */
export function NavMenuDrawer({ visible, items, onClose }: NavMenuDrawerProps) {
  const [mounted, setMounted] = useState(visible);
  const translateX = useSharedValue(PANEL_WIDTH);
  const backdropOpacity = useSharedValue(0);

  useEffect(() => {
    if (visible) {
      setMounted(true);
      translateX.value = withTiming(0, { duration: motion.smooth });
      backdropOpacity.value = withTiming(1, { duration: motion.smooth });
    } else if (mounted) {
      translateX.value = withTiming(PANEL_WIDTH, { duration: motion.quick });
      backdropOpacity.value = withTiming(0, { duration: motion.quick }, (finished) => {
        if (finished) runOnJS(setMounted)(false);
      });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible]);

  const panelStyle = useAnimatedStyle(() => ({ transform: [{ translateX: translateX.value }] }));
  const backdropStyle = useAnimatedStyle(() => ({ opacity: backdropOpacity.value }));

  if (!mounted) return null;

  return (
    <Modal visible transparent animationType="none" onRequestClose={onClose}>
      <View style={styles.root}>
        <Pressable accessibilityRole="button" style={StyleSheet.absoluteFill} onPress={onClose}>
          <Animated.View style={[styles.backdrop, backdropStyle]} />
        </Pressable>
        <Animated.View style={[styles.panel, panelStyle]}>
          <View style={styles.header}>
            <View>
              <Text style={styles.eyebrow}>PELADEIRO</Text>
              <Text accessibilityRole="header" style={styles.title}>Menu</Text>
            </View>
            <Pressable accessibilityRole="button" accessibilityLabel="Fechar menu" onPress={onClose} style={styles.closeButton} hitSlop={10}>
              <Ionicons name="close" size={20} color={colors.textSecondary} />
            </Pressable>
          </View>
          <View style={styles.divider} />
          <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.items}>
            {items.map((item, index) => {
              const image = MENU_IMAGES[item.key];

              return (
              <View key={item.key}>
                <Pressable accessibilityRole="button" style={({ pressed }) => [styles.item, pressed && styles.itemPressed]} onPress={item.onPress}>
                  <View style={[styles.iconWrap, !!image && styles.iconWrapImage]}>
                    {image ? <Image source={image} contentFit="contain" style={styles.menuImage} /> : <Ionicons name={item.icon} size={19} color={colors.primary} />}
                  </View>
                  <Text style={styles.itemLabel} numberOfLines={2}>{item.label}</Text>
                  {item.badge && (
                    item.badge === 'PRO' ? <ProBadge /> : <View style={styles.badge}><Text style={styles.badgeText}>{item.badge}</Text></View>
                  )}
                  <View style={styles.chevron}><Ionicons name="chevron-forward" size={15} color={colors.textMuted} /></View>
                </Pressable>
                {index < items.length - 1 && <View style={styles.itemDivider} />}
              </View>
              );
            })}
          </ScrollView>
          <View style={styles.footer}>
            <Ionicons name="football-outline" size={15} color={colors.textMuted} />
            <Text style={styles.footerText}>Pelada Manager</Text>
          </View>
        </Animated.View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  backdrop: { flex: 1, backgroundColor: colors.overlay },
  panel: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    right: 0,
    width: '100%',
    maxWidth: PANEL_WIDTH,
    backgroundColor: colors.surface,
    borderLeftWidth: 1,
    borderColor: colors.border,
    paddingTop: 54,
    paddingHorizontal: spacing.lg,
  },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingBottom: spacing.lg },
  eyebrow: { color: colors.primary, fontSize: fontSizes.caption, fontWeight: '900', letterSpacing: 1.4 },
  title: { color: colors.textPrimary, fontSize: 25, fontWeight: '900', marginTop: 1 },
  closeButton: { width: 36, height: 36, borderRadius: radii.pill, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.surfaceRaised, borderWidth: 1, borderColor: colors.border },
  divider: { height: 1, backgroundColor: colors.border, marginBottom: spacing.sm },
  items: { gap: 6, paddingVertical: spacing.sm },
  itemDivider: { height: 1, backgroundColor: colors.border, marginLeft: 60, opacity: 0.7 },
  item: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingVertical: 10,
    paddingHorizontal: 10,
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: 'transparent',
  },
  itemPressed: { backgroundColor: colors.surfaceRaised, borderColor: colors.border },
  iconWrap: { width: 42, height: 42, borderRadius: radii.md, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.primaryMuted },
  iconWrapImage: { backgroundColor: 'transparent' },
  menuImage: { width: 42, height: 42 },
  itemLabel: { color: colors.textPrimary, fontSize: 14, fontWeight: '700', flex: 1, flexShrink: 1, minWidth: 0 },
  badge: {
    backgroundColor: colors.primary,
    borderRadius: radii.pill,
    paddingHorizontal: 7,
    paddingVertical: 2,
  },
  badgeText: { color: colors.bg, fontSize: fontSizes.caption, fontWeight: '900' },
  chevron: { flexShrink: 0 },
  footer: { flexDirection: 'row', gap: 6, alignItems: 'center', paddingVertical: spacing.lg, borderTopWidth: 1, borderColor: colors.border },
  footerText: { color: colors.textMuted, fontSize: fontSizes.caption, fontWeight: '700' },
});

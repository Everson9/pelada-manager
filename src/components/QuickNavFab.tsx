import { useCallback, useEffect, useRef, useState } from 'react';
import { Animated, Easing, Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { Image } from 'expo-image';
import { router, usePathname } from 'expo-router';
import Ionicons from '@expo/vector-icons/Ionicons';

import { useAppState } from '@/src/state/AppStateContext';
import { ProBadge } from './ProBadge';
import { ColunaSobreposta } from '@/src/components/WebViewport';
import { colors } from '@/src/theme/colors';
import { DRIVER_NATIVO } from '@/src/lib/animacao';
import { motion } from '@/src/theme/motion';
import { fontSizes } from '@/src/theme/typography';

const HANDLE_IMAGE = require('../../assets/cards/quicknav-handle-v2.webp');
const QUICK_NAV_IMAGES = {
  matchday: require('../../assets/navigation/matchday.webp'),
  mercado: require('../../assets/navigation/mercado.webp'),
  financeiro: require('../../assets/navigation/financeiro.webp'),
  historico: require('../../assets/navigation/historico.webp'),
  mural: require('../../assets/navigation/mural.webp'),
  ranking: require('../../assets/navigation/ranking.webp'),
};

// Radius has to be big enough that the CHORD between adjacent icons clears
// their size + label — with 6 icons over a 160° sweep (32° apart), chord =
// 2*R*sin(16°) ≈ 0.55*R. At R=190 that's ~105px between icon centers,
// comfortably more than the 48px icon + its label need.
const RADIUS = 155;
const START_ANGLE_DEG = -80;
const END_ANGLE_DEG = 80;
interface QuickNavItem {
  key: string;
  icon: keyof typeof Ionicons.glyphMap;
  image: number;
  label: string;
  route: string;
  /** Small star badge on the icon — pelada hasn't unlocked this one yet. */
  pro?: boolean;
}

/** Floating quick-navigation button. Tapping it fans out a half-moon of shortcut icons (see ITEMS below) over a
 *  translucent backdrop that still shows the app underneath — tapping the
 *  backdrop, or any icon, closes it again. Separate from NavMenuDrawer
 *  (the full hamburger menu, everything in the app) — this is only the
 *  handful of screens used every single week. */
// Screens that exist outside any pelada context — home/auth/onboarding.
// activePelada alone isn't enough to gate this: it stays set after leaving
// a pelada (nothing clears it just from navigating back to /peladas), so
// without this the FAB would keep showing on Home pointed at whatever
// pelada was last open.
const HIDDEN_ON_ROUTES = new Set(['/', '/login', '/peladas', '/create-event', '/admin']);

export function QuickNavFab() {
  const { activePelada, activeEvent, roleFor, isPeladaPro } = useAppState();
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const [rendered, setRendered] = useState(false);
  const backdropOpacity = useRef(new Animated.Value(0)).current;
  const itemProgress = useRef(Array.from({ length: 6 }, () => new Animated.Value(0))).current;
  const handleScale = useRef(new Animated.Value(1)).current;
  const handleOpacity = useRef(new Animated.Value(1)).current;
  const handleOffsetX = useRef(new Animated.Value(0)).current;
  const hasOpened = useRef(false);
  const handleTransitioning = useRef(false);

  function animateHandleScale(toValue: number) {
    Animated.spring(handleScale, { toValue, useNativeDriver: DRIVER_NATIVO, friction: 6, tension: 80 }).start();
  }

  function openQuickNav() {
    if (open || rendered) return;
    handleTransitioning.current = true;
    Animated.parallel([
      Animated.timing(handleOpacity, { toValue: 0, duration: motion.instant, useNativeDriver: DRIVER_NATIVO }),
      Animated.timing(handleOffsetX, { toValue: -14, duration: motion.instant, easing: Easing.in(Easing.cubic), useNativeDriver: DRIVER_NATIVO }),
      Animated.timing(handleScale, { toValue: 0.72, duration: motion.instant, useNativeDriver: DRIVER_NATIVO }),
    ]).start(({ finished }) => {
      if (!finished) return;
      hasOpened.current = true;
      setOpen(true);
    });
  }

  const returnHandle = useCallback(() => {
    handleOpacity.setValue(0);
    handleOffsetX.setValue(-14);
    handleScale.setValue(0.72);
    Animated.parallel([
      Animated.timing(handleOpacity, { toValue: 1, duration: motion.quick, useNativeDriver: DRIVER_NATIVO }),
      Animated.spring(handleOffsetX, { toValue: 0, useNativeDriver: DRIVER_NATIVO, friction: 7, tension: 85 }),
      Animated.spring(handleScale, { toValue: 1, useNativeDriver: DRIVER_NATIVO, friction: 6, tension: 90 }),
    ]).start(() => {
      handleTransitioning.current = false;
    });
  }, [handleOpacity, handleOffsetX, handleScale]);

  const canManage = !!activePelada && ['dono', 'diretoria'].includes(roleFor(activePelada.id) ?? '');

  useEffect(() => {
    if (open) {
      setRendered(true);
      Animated.timing(backdropOpacity, { toValue: 1, duration: motion.quick, useNativeDriver: DRIVER_NATIVO }).start();
      Animated.stagger(
        45,
        itemProgress.map((v) =>
          Animated.spring(v, { toValue: 1, useNativeDriver: DRIVER_NATIVO, friction: 7, tension: 60 })
        )
      ).start();
    } else {
      Animated.timing(backdropOpacity, { toValue: 0, duration: motion.quick, useNativeDriver: DRIVER_NATIVO }).start();
      Animated.stagger(
        25,
        [...itemProgress].reverse().map((v) =>
          Animated.timing(v, { toValue: 0, duration: motion.instant, easing: Easing.in(Easing.cubic), useNativeDriver: DRIVER_NATIVO })
        )
      ).start(() => {
        setRendered(false);
        if (hasOpened.current) returnHandle();
      });
    }
  }, [open, backdropOpacity, itemProgress, returnHandle]);

  // Once the round has actually started (dia de jogo em andamento), the
  // focus is the match itself — the shortcut fan-out to other screens (Mercado,
  // Financeiro, Histórico...) doesn't belong in that moment.
  if (!activePelada || HIDDEN_ON_ROUTES.has(pathname) || activeEvent?.started) return null;

  const isPro = isPeladaPro(activePelada.id);
  const items: QuickNavItem[] = [
    { key: 'matchday', icon: 'football-outline', image: QUICK_NAV_IMAGES.matchday, label: 'Dia de jogo', route: '/matchday' },
    { key: 'mercado', icon: 'pricetags-outline', image: QUICK_NAV_IMAGES.mercado, label: 'Tribunal', route: '/mercado' },
    canManage
      ? { key: 'financeiro', icon: 'cash-outline', image: QUICK_NAV_IMAGES.financeiro, label: 'Financeiro', route: '/financeiro', pro: !isPro }
      : { key: 'billing', icon: 'wallet-outline', image: QUICK_NAV_IMAGES.financeiro, label: 'Cobrança', route: '/financeiro' },
    { key: 'history', icon: 'time-outline', image: QUICK_NAV_IMAGES.historico, label: 'Histórico', route: '/history' },
    { key: 'mural', icon: 'megaphone-outline', image: QUICK_NAV_IMAGES.mural, label: 'Mural', route: '/mural', pro: !isPro },
    { key: 'ranking', icon: 'trophy-outline', image: QUICK_NAV_IMAGES.ranking, label: 'Ranking', route: '/ranking', pro: !isPro },
  ];

  function go(route: string) {
    setOpen(false);
    router.push(route as never);
  }

  return (
    <>
      <Animated.View style={[styles.handle, { opacity: handleOpacity, transform: [{ translateX: handleOffsetX }, { scale: handleScale }] }]}>
        <Pressable accessibilityRole="button"
          accessibilityLabel="Atalhos rápidos"
          onPress={openQuickNav}
          onPressIn={() => animateHandleScale(0.88)}
          onPressOut={() => { if (!handleTransitioning.current) animateHandleScale(1); }}
          onHoverIn={() => { if (!handleTransitioning.current) animateHandleScale(1.12); }}
          onHoverOut={() => { if (!handleTransitioning.current) animateHandleScale(1); }}
          style={styles.handlePressable}
          hitSlop={8}
        >
          <View style={styles.handleIcon}>
            <Image source={HANDLE_IMAGE} contentFit="contain" style={styles.handleImage} />
          </View>
        </Pressable>
      </Animated.View>

      <Modal visible={rendered} transparent animationType="none" onRequestClose={() => setOpen(false)}>
        {/* No navegador o Modal monta fora da coluna do app: sem isto, os itens do
            menu (position absolute, left: 0) se ancoram na JANELA e abrem longe do
            botão que os chamou, que vive na borda da coluna. */}
        <ColunaSobreposta>
        <Pressable accessibilityRole="button" style={StyleSheet.absoluteFill} onPress={() => setOpen(false)}>
          <Animated.View style={[styles.backdrop, { opacity: backdropOpacity }]} />
        </Pressable>

        {items.map((item, index) => {
          const angleDeg = START_ANGLE_DEG + ((END_ANGLE_DEG - START_ANGLE_DEG) * index) / (items.length - 1);
          const angleRad = (angleDeg * Math.PI) / 180;
          const targetX = Math.cos(angleRad) * RADIUS;
          const targetY = Math.sin(angleRad) * RADIUS;
          const p = itemProgress[index];
          const translateX = p.interpolate({ inputRange: [0, 1], outputRange: [0, targetX] });
          const translateY = p.interpolate({ inputRange: [0, 1], outputRange: [0, targetY] });

          return (
            <Animated.View
              key={item.key}
              pointerEvents={open ? 'box-none' : 'none'}
              style={[
                styles.itemWrap,
                { opacity: p, transform: [{ translateX }, { translateY }, { scale: p }] },
              ]}
            >
              <Pressable accessibilityRole="button" accessibilityLabel={`Ir para ${item.label}`} style={styles.itemButton} onPress={() => go(item.route)}>
                <Image source={item.image} contentFit="contain" style={styles.itemImage} />
                {item.pro && (
                  <View style={styles.itemProBadge}>
                    <ProBadge iconOnly />
                  </View>
                )}
              </Pressable>
              <View style={styles.itemLabelPill}>
                <Text style={styles.itemLabel} numberOfLines={1}>
                  {item.label}
                </Text>
              </View>
            </Animated.View>
          );
        })}
        </ColunaSobreposta>
      </Modal>
    </>
  );
}

const styles = StyleSheet.create({
  handle: {
    position: 'absolute',
    left: -20,
    top: '50%',
    marginTop: -31,
    width: 62,
    height: 62,
    borderRadius: 31,
    zIndex: 20,
    shadowColor: colors.shadow,
    shadowOpacity: 0.28,
    shadowRadius: 9,
    shadowOffset: { width: 0, height: 3 },
    elevation: 6,
  },
  handleIcon: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingLeft: 10,
  },
  handleImage: { width: 62, height: 62 },
  handlePressable: {
    flex: 1,
    borderRadius: 31,
  },
  backdrop: {
    ...StyleSheet.absoluteFill,
    backgroundColor: 'rgba(6,17,31,0.6)',
  },
  itemWrap: {
    position: 'absolute',
    left: 0,
    top: '50%',
    marginTop: -24,
    alignItems: 'center',
    width: 48,
  },
  itemButton: {
    width: 48,
    height: 48,
    borderRadius: 24,
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: colors.shadow,
    shadowOpacity: 0.35,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 3 },
    elevation: 8,
  },
  itemImage: { width: 48, height: 48 },
  itemProBadge: {
    position: 'absolute',
    top: -2,
    right: -2,
    width: 16,
    height: 16,
  },
  itemLabelPill: {
    marginTop: 5,
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 8,
    backgroundColor: 'rgba(6,17,31,0.85)',
  },
  itemLabel: {
    fontSize: fontSizes.caption,
    fontWeight: '700',
    color: colors.white,
    textAlign: 'center',
  },
});

import { useEffect } from 'react';
import { Pressable, StyleSheet } from 'react-native';
import Animated, {
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withSequence,
  withTiming,
} from 'react-native-reanimated';
import Ionicons from '@expo/vector-icons/Ionicons';
import { colors, radii } from '@/src/theme/colors';
import type { PlayerStatus } from '@/src/state/types';
import { motion } from '@/src/theme/motion';

interface SelfStatusFabProps {
  status: PlayerStatus | null;
  onPress: () => void;
  /** Raises the button clear of the dono/diretoria action row rendered below it. */
  raised?: boolean;
}


/** Floating circular button (bottom-center) — the entry point into SelfStatusModal.
 *  Pulses to draw attention while the user hasn't responded yet ("aberta" + no status). */
export function SelfStatusFab({ status, onPress, raised = false }: SelfStatusFabProps) {
  const needsAttention = status == null;
  const pulse = useSharedValue(0);

  useEffect(() => {
    if (!needsAttention) {
      pulse.value = 0;
      return;
    }
    pulse.value = withRepeat(withSequence(withTiming(1, { duration: motion.celebrate }), withTiming(0, { duration: motion.celebrate })), -1, false);
  }, [needsAttention, pulse]);

  const ringStyle = useAnimatedStyle(() => ({
    opacity: needsAttention ? 0.5 - pulse.value * 0.4 : 0,
    transform: [{ scale: 1 + pulse.value * 0.35 }],
  }));

  const bg = status === 'desistiu' ? colors.dangerBg : colors.primary;
  const iconColor = status === 'desistiu' ? colors.danger : colors.bg;
  const iconName =
    status === 'confirmou' || status === 'confirmado'
      ? 'checkmark'
      : status === 'desistiu'
        ? 'close'
        : 'person-outline';

  return (
    <Pressable accessibilityRole="button" accessibilityLabel="Responder presença na pelada" style={[styles.wrap, raised && styles.wrapRaised]} onPress={onPress} hitSlop={12}>
      {needsAttention && <Animated.View style={[styles.ring, ringStyle]} />}
      {/* View, não Pressable: o toque já é do Pressable de fora, e dois
          botões aninhados faziam o leitor de tela anunciar duas vezes — o de
          dentro sem nome nenhum. */}
      <Animated.View style={[styles.fab, { backgroundColor: bg }]}>
        <Ionicons name={iconName} size={28} color={iconColor} />
      </Animated.View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  wrap: {
    position: 'absolute',
    bottom: 24,
    alignSelf: 'center',
    width: 64,
    height: 64,
    alignItems: 'center',
    justifyContent: 'center',
  },
  wrapRaised: { bottom: 96 },
  ring: {
    position: 'absolute',
    width: 64,
    height: 64,
    borderRadius: radii.pill,
    backgroundColor: colors.primary,
  },
  fab: {
    width: 64,
    height: 64,
    borderRadius: radii.pill,
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: colors.shadow,
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.3,
    shadowRadius: 8,
    elevation: 6,
  },
});

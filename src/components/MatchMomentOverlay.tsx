import { Modal, StyleSheet, Text, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import Ionicons from '@expo/vector-icons/Ionicons';
import Animated, {
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withSequence,
  withTiming,
} from 'react-native-reanimated';
import { useEffect, useRef } from 'react';
import { colors, gradients, radii } from '@/src/theme/colors';
import { motion } from '@/src/theme/motion';
import { fontSizes } from '@/src/theme/typography';

type Moment = 'kickoff' | 'draw';

interface MatchMomentOverlayProps {
  visible: boolean;
  moment: Moment;
  onComplete: () => void;
}

const COPY: Record<Moment, { eyebrow: string; title: string; icon: keyof typeof Ionicons.glyphMap }> = {
  kickoff: { eyebrow: 'DIA DE JOGO', title: 'A bola vai rolar', icon: 'football' },
  draw: { eyebrow: 'SORTEIO AO VIVO', title: 'Montando os times', icon: 'shuffle' },
};

/** A short, intentional transition for the two ceremonial moments of a pelada. */
export function MatchMomentOverlay({ visible, moment, onComplete }: MatchMomentOverlayProps) {
  const scale = useSharedValue(0.72);
  const opacity = useSharedValue(0);
  const spin = useSharedValue(0);
  const copy = COPY[moment];
  // O pai passa `onComplete` como arrow inline e re-renderiza a cada segundo
  // (relógio da partida). Com a função nas deps, o timer era limpo e recriado
  // a cada render e nunca disparava: o overlay do sorteio ficava preso na
  // tela. A ref guarda sempre a versão mais nova sem reiniciar o timer.
  const onCompleteRef = useRef(onComplete);
  onCompleteRef.current = onComplete;

  useEffect(() => {
    if (!visible) return;
    scale.value = 0.72;
    opacity.value = 0;
    spin.value = 0;
    opacity.value = withTiming(1, { duration: motion.quick });
    scale.value = withSequence(
      withTiming(1.08, { duration: motion.smooth, easing: Easing.out(Easing.cubic) }),
      withTiming(1, { duration: motion.quick })
    );
    spin.value = withRepeat(withTiming(1, { duration: motion.celebrate, easing: Easing.linear }), 2, false);
    const timer = setTimeout(() => onCompleteRef.current(), moment === 'kickoff' ? 1450 : 1250);
    return () => clearTimeout(timer);
  }, [moment, opacity, scale, spin, visible]);

  const cardStyle = useAnimatedStyle(() => ({
    opacity: opacity.value,
    transform: [{ scale: scale.value }],
  }));
  const iconStyle = useAnimatedStyle(() => ({
    transform: [{ rotate: `${spin.value * 720}deg` }],
  }));

  return (
    <Modal visible={visible} transparent animationType="none" statusBarTranslucent>
      <View style={styles.backdrop}>
        <Animated.View style={[styles.card, cardStyle]}>
          <LinearGradient colors={gradients.hero} style={styles.gradient}>
            <View style={styles.ring}>
              <Animated.View style={iconStyle}>
                <Ionicons name={copy.icon} size={42} color={colors.primary} />
              </Animated.View>
            </View>
            <Text style={styles.eyebrow}>{copy.eyebrow}</Text>
            <Text accessibilityRole="header" style={styles.title}>{copy.title}</Text>
            <View style={styles.progressTrack}><View style={styles.progress} /></View>
          </LinearGradient>
        </Animated.View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.overlay, padding: 28 },
  card: { width: '100%', maxWidth: 360, borderRadius: radii.lg, overflow: 'hidden', borderWidth: 1, borderColor: colors.borderStrong },
  gradient: { alignItems: 'center', paddingVertical: 38, paddingHorizontal: 24 },
  ring: { width: 96, height: 96, borderRadius: 48, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.primaryMuted, borderWidth: 1, borderColor: colors.primary },
  eyebrow: { color: colors.primary, fontSize: fontSizes.caption, fontWeight: '900', letterSpacing: 2, marginTop: 22 },
  title: { color: colors.textPrimary, fontSize: 26, fontWeight: '900', marginTop: 7, textAlign: 'center' },
  progressTrack: { width: 116, height: 4, borderRadius: 99, backgroundColor: colors.border, marginTop: 24, overflow: 'hidden' },
  progress: { height: '100%', width: '72%', backgroundColor: colors.primary, borderRadius: 99 },
});

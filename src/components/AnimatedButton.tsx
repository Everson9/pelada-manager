import { useCallback, useEffect } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View, type PressableProps, type StyleProp, type ViewStyle, type TextStyle } from 'react-native';
import Animated, {
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withRepeat,
  withSequence,
  withTiming,
} from 'react-native-reanimated';
import { colors, gradients, radii } from '@/src/theme/colors';
import { typography } from '@/src/theme/typography';
import { LinearGradient } from 'expo-linear-gradient';
import { motion } from '@/src/theme/motion';

const AnimatedPressable = Animated.createAnimatedComponent(Pressable);

type Variant = 'primary' | 'secondary' | 'danger' | 'ghost';

interface AnimatedButtonProps extends Omit<PressableProps, 'style'> {
  label: string;
  variant?: Variant;
  disabled?: boolean;
  loading?: boolean;
  /** Attention marker: three quick pulses, then a calm pause. */
  statusPulse?: boolean;
  style?: StyleProp<ViewStyle>;
  textStyle?: StyleProp<TextStyle>;
}

const VARIANT_STYLES: Record<Variant, { bg: string; text: string; border?: string }> = {
  primary: { bg: colors.primary, text: colors.bg },
  secondary: { bg: colors.surfaceRaised, text: colors.primary, border: colors.borderStrong },
  danger: { bg: colors.dangerBg, text: colors.danger },
  ghost: { bg: 'transparent', text: colors.textSecondary },
};

/** Button with a soft press-scale and web hover glow — makes tap targets feel alive instead of static. */
export function AnimatedButton({
  label,
  variant = 'primary',
  disabled,
  loading = false,
  statusPulse = false,
  style,
  textStyle,
  onPressIn,
  onPressOut,
  ...rest
}: AnimatedButtonProps) {
  const scale = useSharedValue(1);
  const glow = useSharedValue(0);
  const pulse = useSharedValue(0);
  const v = VARIANT_STYLES[variant];
  const isPrimary = variant === 'primary';

  const animatedStyle = useAnimatedStyle(() => ({
    transform: [{ scale: scale.value }],
    opacity: 0.85 + glow.value * 0.15,
  }));
  const pulseStyle = useAnimatedStyle(() => ({
    opacity: 0.65 + pulse.value * 0.35,
    transform: [{ scale: 1 + pulse.value * 0.75 }],
  }));

  useEffect(() => {
    if (!statusPulse) {
      pulse.value = 0;
      return;
    }
    pulse.value = withRepeat(
      withSequence(
        withRepeat(
          withSequence(withTiming(1, { duration: motion.quick }), withTiming(0, { duration: motion.quick })),
          3,
          false
        ),
        withDelay(1800, withTiming(0, { duration: 1 }))
      ),
      -1,
      false
    );
  }, [pulse, statusPulse]);

  const handlePressIn = useCallback(
    (e: Parameters<NonNullable<PressableProps['onPressIn']>>[0]) => {
      scale.value = withTiming(0.97, { duration: motion.instant });
      onPressIn?.(e);
    },
    [onPressIn, scale]
  );
  const handlePressOut = useCallback(
    (e: Parameters<NonNullable<PressableProps['onPressOut']>>[0]) => {
      scale.value = withTiming(1, { duration: motion.instant });
      onPressOut?.(e);
    },
    [onPressOut, scale]
  );
  const handleHoverIn = useCallback(() => {
    glow.value = withTiming(1, { duration: motion.instant });
  }, [glow]);
  const handleHoverOut = useCallback(() => {
    glow.value = withTiming(0, { duration: motion.instant });
  }, [glow]);

  return (
    <AnimatedPressable
      accessibilityRole="button"
      {...rest}
      disabled={disabled || loading}
      onPressIn={handlePressIn}
      onPressOut={handlePressOut}
      onHoverIn={handleHoverIn}
      onHoverOut={handleHoverOut}
      style={[
        styles.base,
        {
          backgroundColor: isPrimary ? 'transparent' : v.bg,
          borderWidth: v.border ? 1 : 0,
          borderColor: v.border,
        },
        (disabled || loading) && styles.disabled,
        animatedStyle,
        style,
      ]}
    >
      {isPrimary && <LinearGradient pointerEvents="none" colors={gradients.primary} style={styles.primaryGradient} />}
      {loading ? <ActivityIndicator color={v.text} size="small" /> : (
        <View style={styles.content}>
          {statusPulse && <Animated.View style={[styles.statusDot, pulseStyle]} />}
          <Text style={[styles.text, { color: v.text }, textStyle]}>{label}</Text>
        </View>
      )}
    </AnimatedPressable>
  );
}

const styles = StyleSheet.create({
  base: {
    borderRadius: radii.md,
    paddingVertical: 14,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  disabled: { opacity: 0.4 },
  content: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, minWidth: 0, maxWidth: '100%' },
  primaryGradient: { ...StyleSheet.absoluteFill },
  statusDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: colors.danger },
  text: { fontFamily: typography.displayBold, fontSize: 17, letterSpacing: 0.25, flexShrink: 1, textAlign: 'center' },
});

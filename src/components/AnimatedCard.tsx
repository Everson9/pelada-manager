import { useCallback, type ReactNode } from 'react';
import { Pressable, StyleSheet, type PressableProps, type StyleProp, type ViewStyle } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { colors, radii } from '@/src/theme/colors';
import { motion } from '@/src/theme/motion';

const AnimatedPressable = Animated.createAnimatedComponent(Pressable);

interface AnimatedCardProps extends Omit<PressableProps, 'style'> {
  children: ReactNode;
  style?: StyleProp<ViewStyle>;
}

/** List-item card that lifts slightly and glows the border on hover/press — makes long lists feel tactile instead of flat. */
export function AnimatedCard({ children, style, ...rest }: AnimatedCardProps) {
  const scale = useSharedValue(1);
  const glow = useSharedValue(0);

  const animatedStyle = useAnimatedStyle(() => ({
    transform: [{ scale: scale.value }],
    borderColor: glow.value > 0.5 ? colors.primary : colors.border,
  }));

  const handlePressIn = useCallback(() => {
    scale.value = withTiming(0.98, { duration: motion.instant });
  }, [scale]);
  const handlePressOut = useCallback(() => {
    scale.value = withTiming(1, { duration: motion.instant });
  }, [scale]);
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
      onPressIn={handlePressIn}
      onPressOut={handlePressOut}
      onHoverIn={handleHoverIn}
      onHoverOut={handleHoverOut}
      style={[styles.base, animatedStyle, style]}
    >
      {children}
    </AnimatedPressable>
  );
}

const styles = StyleSheet.create({
  base: {
    backgroundColor: colors.surface,
    borderRadius: radii.lg,
    borderWidth: 1,
    borderColor: colors.border,
    padding: 16,
  },
});

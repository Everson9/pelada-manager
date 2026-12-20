import { useAnimatedScrollHandler, useAnimatedStyle, useSharedValue, interpolate, Extrapolation } from 'react-native-reanimated';

/** Header subtly dims + tightens as the user scrolls a long list — a small cue that content is moving beneath it, without being a sticky/blurred header (keeps native ScrollView behavior intact). */
export function useScrollFadeHeader() {
  const scrollY = useSharedValue(0);

  const scrollHandler = useAnimatedScrollHandler((event) => {
    scrollY.value = event.contentOffset.y;
  });

  const headerAnimatedStyle = useAnimatedStyle(() => ({
    opacity: interpolate(scrollY.value, [0, 60], [1, 0.82], Extrapolation.CLAMP),
    transform: [
      { translateY: interpolate(scrollY.value, [0, 60], [0, -4], Extrapolation.CLAMP) },
    ],
  }));

  return { scrollHandler, headerAnimatedStyle };
}

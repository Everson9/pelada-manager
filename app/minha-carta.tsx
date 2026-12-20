import { lazy, Suspense } from 'react';
import { ActivityIndicator, View } from 'react-native';

import { colors } from '@/src/theme/colors';

// PlayerCard (rendered inside MyCardScreenContent) statically requires ~35
// card frame/cosmetic webp images (~3-3.5MB combined, see PlayerCard.tsx).
// Splitting it into its own chunk via dynamic import means visitors who
// never open "minha carta" don't pay for that weight in the main bundle —
// Expo's Metro web bundler auto-splits on `import()` in production
// (requires @expo/metro-runtime, included by default via expo-router).
const MyCardScreenContent = lazy(() => import('@/src/components/MyCardScreenContent'));

export default function MyCardScreen() {
  return (
    <Suspense
      fallback={
        <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.bg }}>
          <ActivityIndicator color={colors.primary} />
        </View>
      }
    >
      <MyCardScreenContent />
    </Suspense>
  );
}

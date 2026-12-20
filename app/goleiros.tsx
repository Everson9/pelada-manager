import { lazy, Suspense } from 'react';
import { ActivityIndicator, View } from 'react-native';

import { colors } from '@/src/theme/colors';

// Goleiros is a small, rarely-visited-on-cold-start screen. Splitting it
// into its own chunk means visitors who never open it don't pay for its
// weight in the main bundle — same pattern as matchday/roster.
const GoleirosScreenContent = lazy(() => import('@/src/components/GoleirosScreenContent'));

export default function GoleirosScreen() {
  return (
    <Suspense
      fallback={
        <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.bg }}>
          <ActivityIndicator color={colors.primary} />
        </View>
      }
    >
      <GoleirosScreenContent />
    </Suspense>
  );
}

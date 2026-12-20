import { lazy, Suspense } from 'react';
import { ActivityIndicator, View } from 'react-native';

import { colors } from '@/src/theme/colors';

// History is a heavy, rarely-visited-on-cold-start screen (round cards,
// destaques, pagination). Splitting it into its own chunk means visitors
// who never open it don't pay for its weight in the main bundle — same
// pattern as matchday/roster.
const HistoryScreenContent = lazy(() => import('@/src/components/HistoryScreenContent'));

export default function HistoryScreen() {
  return (
    <Suspense
      fallback={
        <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.bg }}>
          <ActivityIndicator color={colors.primary} />
        </View>
      }
    >
      <HistoryScreenContent />
    </Suspense>
  );
}
